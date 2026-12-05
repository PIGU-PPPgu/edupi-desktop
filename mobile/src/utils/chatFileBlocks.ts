// Parser & metadata helpers for `edupi-file` generated document/image/audio/archive cards across Chat, Artifacts & Materials

export type GeneratedFileKind = 'word' | 'ppt' | 'excel' | 'pdf' | 'image' | 'audio' | 'archive' | 'other';

export interface GeneratedFileCardItem {
  id: string;
  material_id?: string;
  title: string;
  file_name: string;
  file_kind: GeneratedFileKind;
  mime_type: string;
  size_bytes: number;
  storage_path: string;
  signed_url: string;
  summary?: string;
}

export function normalizeFileKind(raw?: string, fileName?: string, mime?: string): GeneratedFileKind {
  const k = (raw || '').toLowerCase();
  if (
    k === 'word' ||
    k === 'ppt' ||
    k === 'excel' ||
    k === 'pdf' ||
    k === 'image' ||
    k === 'audio' ||
    k === 'archive'
  ) {
    return k;
  }
  const fn = (fileName || '').toLowerCase();
  const m = (mime || '').toLowerCase();
  if (fn.endsWith('.docx') || fn.endsWith('.doc') || m.includes('wordprocessingml')) return 'word';
  if (fn.endsWith('.pptx') || fn.endsWith('.ppt') || m.includes('presentationml')) return 'ppt';
  if (fn.endsWith('.xlsx') || fn.endsWith('.xls') || m.includes('spreadsheetml')) return 'excel';
  if (fn.endsWith('.pdf') || m.includes('pdf')) return 'pdf';
  if (/\.(png|jpg|jpeg|webp|heic)$/i.test(fn) || m.startsWith('image/')) return 'image';
  if (/\.(mp3|m4a|wav|aac|ogg)$/i.test(fn) || m.startsWith('audio/')) return 'audio';
  if (/\.(zip|tar|gz)$/i.test(fn) || m.includes('zip')) return 'archive';
  return 'other';
}

export function guessMimeTypeFromName(fileName: string, kind: GeneratedFileKind): string {
  switch (kind) {
    case 'word':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'ppt':
      return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    case 'excel':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'pdf':
      return 'application/pdf';
    case 'image':
      return fileName.toLowerCase().endsWith('.jpg') || fileName.toLowerCase().endsWith('.jpeg')
        ? 'image/jpeg'
        : 'image/png';
    case 'audio':
      return fileName.toLowerCase().endsWith('.wav') ? 'audio/wav' : 'audio/mpeg';
    case 'archive':
      return 'application/zip';
    default:
      return 'application/octet-stream';
  }
}

export function formatFileBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getFileKindVisual(kind: GeneratedFileKind): {
  badge: string;
  label: string;
  color: string;
  bgLight: string;
  bgDark: string;
  icon: string;
  uti: string;
} {
  switch (kind) {
    case 'word':
      return {
        badge: 'DOCX',
        label: 'Word 文档',
        color: '#2563EB',
        bgLight: '#EFF6FF',
        bgDark: '#172554',
        icon: 'doc.text.fill',
        uti: 'org.openxmlformats.wordprocessingml.document',
      };
    case 'ppt':
      return {
        badge: 'PPTX',
        label: 'PPT 课件',
        color: '#C25938',
        bgLight: '#FDF1EC',
        bgDark: '#3A1E15',
        icon: 'rectangle.on.rectangle.angled',
        uti: 'org.openxmlformats.presentationml.presentation',
      };
    case 'excel':
      return {
        badge: 'XLSX',
        label: 'Excel 表格',
        color: '#1F7A53',
        bgLight: '#ECFDF5',
        bgDark: '#123124',
        icon: 'tablecells.fill',
        uti: 'org.openxmlformats.spreadsheetml.sheet',
      };
    case 'pdf':
      return {
        badge: 'PDF',
        label: 'A4 排版 PDF',
        color: '#C0392B',
        bgLight: '#FEF2F2',
        bgDark: '#3B1515',
        icon: 'doc.richtext.fill',
        uti: 'com.adobe.pdf',
      };
    case 'image':
      return {
        badge: 'PNG',
        label: '高清图片',
        color: '#7C3AED',
        bgLight: '#F5F3FF',
        bgDark: '#261842',
        icon: 'photo.fill',
        uti: 'public.png',
      };
    case 'audio':
      return {
        badge: 'MP3',
        label: '教学音频',
        color: '#0D9488',
        bgLight: '#F0FDFA',
        bgDark: '#113330',
        icon: 'waveform',
        uti: 'public.mp3',
      };
    case 'archive':
      return {
        badge: 'ZIP',
        label: '备课材料包',
        color: '#B45309',
        bgLight: '#FFFBEB',
        bgDark: '#3A260D',
        icon: 'doc.zipper',
        uti: 'public.zip-archive',
      };
    default:
      return {
        badge: 'FILE',
        label: '教学文件',
        color: '#4B5563',
        bgLight: '#F3F4F6',
        bgDark: '#1F2937',
        icon: 'doc.fill',
        uti: 'public.data',
      };
  }
}

export function extractFilesFromMarkdown(markdown: string): {
  cleanMarkdown: string;
  files: GeneratedFileCardItem[];
} {
  if (!markdown || !markdown.includes('edupi-file')) {
    return { cleanMarkdown: markdown, files: [] };
  }
  const files: GeneratedFileCardItem[] = [];
  const seenIds = new Set<string>();
  const cleanMarkdown = markdown
    .replace(/```edupi-file\s*\n([\s\S]*?)\n```/gu, (_match, rawJson: string) => {
      try {
        const parsed = JSON.parse(rawJson.trim()) as Partial<GeneratedFileCardItem>;
        const fileName = typeof parsed.file_name === 'string' ? parsed.file_name.trim() : '';
        const storagePath = typeof parsed.storage_path === 'string' ? parsed.storage_path.trim() : '';
        const signedUrl = typeof parsed.signed_url === 'string' ? parsed.signed_url.trim() : '';
        if (fileName && (signedUrl || storagePath)) {
          const id = typeof parsed.id === 'string' && parsed.id ? parsed.id : `file-${files.length + 1}`;
          if (!seenIds.has(id)) {
            seenIds.add(id);
            const fileKind = normalizeFileKind(parsed.file_kind, fileName, parsed.mime_type);
            files.push({
              id,
              material_id: typeof parsed.material_id === 'string' ? parsed.material_id : undefined,
              title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : fileName,
              file_name: fileName,
              file_kind: fileKind,
              mime_type:
                typeof parsed.mime_type === 'string' && parsed.mime_type.trim()
                  ? parsed.mime_type.trim()
                  : guessMimeTypeFromName(fileName, fileKind),
              size_bytes: typeof parsed.size_bytes === 'number' ? parsed.size_bytes : 0,
              storage_path: storagePath,
              signed_url: signedUrl,
              summary: typeof parsed.summary === 'string' ? parsed.summary.trim() : undefined,
            });
          }
        }
      } catch {
        // Ignore partial streaming fence until closed
      }
      return '';
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { cleanMarkdown, files };
}

/** Converts a binary ArtifactRecord (Word/PPT/Excel/PDF/PNG/MP3/ZIP) into a downloadable/previewable file card. */
export function artifactToGeneratedFile(art: {
  artifact_id: string;
  title: string;
  relative_path?: string | null;
  storage_object_key?: string | null;
  size_bytes?: number | null;
  artifact?: Record<string, unknown> | null;
}): GeneratedFileCardItem | null {
  const meta = art.artifact && typeof art.artifact === 'object' ? art.artifact : {};
  const storagePath =
    (typeof art.storage_object_key === 'string' && art.storage_object_key.trim()) ||
    (typeof meta.storage_path === 'string' && meta.storage_path.trim()) ||
    '';
  const signedUrl = typeof meta.signed_url === 'string' ? meta.signed_url.trim() : '';
  if (!storagePath && !signedUrl) return null;

  const fallbackName =
    (art.relative_path ? art.relative_path.split('/').pop() : '') ||
    (storagePath ? storagePath.split('/').pop() : '') ||
    art.title;
  const fileName =
    typeof meta.file_name === 'string' && meta.file_name.trim()
      ? meta.file_name.trim()
      : fallbackName || '教学文件';
  const mimeRaw = typeof meta.mime_type === 'string' ? meta.mime_type.trim() : '';
  const kind = normalizeFileKind(
    typeof meta.file_kind === 'string' ? meta.file_kind : undefined,
    fileName,
    mimeRaw,
  );
  return {
    id: art.artifact_id,
    material_id: typeof meta.material_id === 'string' ? meta.material_id : undefined,
    title: art.title || fileName,
    file_name: fileName,
    file_kind: kind,
    mime_type: mimeRaw || guessMimeTypeFromName(fileName, kind),
    size_bytes:
      typeof art.size_bytes === 'number' && art.size_bytes > 0
        ? art.size_bytes
        : typeof meta.size_bytes === 'number'
          ? meta.size_bytes
          : 0,
    storage_path: storagePath,
    signed_url: signedUrl,
    summary: typeof meta.summary === 'string' ? meta.summary.trim() : undefined,
  };
}

/** Converts a stored MaterialRecord (with storage_object_key) into a downloadable/previewable file card. */
export function materialToGeneratedFile(mat: {
  material_id: string;
  title: string;
  relative_path?: string | null;
  storage_object_key?: string | null;
  material?: Record<string, unknown> | null;
}): GeneratedFileCardItem | null {
  const storagePath = typeof mat.storage_object_key === 'string' ? mat.storage_object_key.trim() : '';
  if (!storagePath) return null;
  const meta = mat.material && typeof mat.material === 'object' ? mat.material : {};
  const fallbackName =
    (mat.relative_path ? mat.relative_path.split('/').pop() : '') ||
    storagePath.split('/').pop() ||
    mat.title;
  const fileName =
    typeof meta.file_name === 'string' && meta.file_name.trim()
      ? meta.file_name.trim()
      : fallbackName || '教学材料';
  const mimeRaw = typeof meta.mime_type === 'string' ? meta.mime_type.trim() : '';
  const kind = normalizeFileKind(
    typeof meta.file_kind === 'string' ? meta.file_kind : undefined,
    fileName,
    mimeRaw,
  );
  return {
    id: mat.material_id,
    material_id: mat.material_id,
    title: mat.title || fileName,
    file_name: fileName,
    file_kind: kind,
    mime_type: mimeRaw || guessMimeTypeFromName(fileName, kind),
    size_bytes: typeof meta.size_bytes === 'number' ? meta.size_bytes : 0,
    storage_path: storagePath,
    signed_url: typeof meta.signed_url === 'string' ? meta.signed_url.trim() : '',
    summary: typeof meta.summary === 'string' ? meta.summary.trim() : undefined,
  };
}
