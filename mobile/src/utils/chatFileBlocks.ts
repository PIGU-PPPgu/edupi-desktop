// Parser & metadata helpers for `edupi-file` generated document/image cards in assistant messages

export type GeneratedFileKind = 'word' | 'ppt' | 'excel' | 'pdf' | 'image' | 'other';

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
  if (k === 'word' || k === 'ppt' || k === 'excel' || k === 'pdf' || k === 'image') return k;
  const fn = (fileName || '').toLowerCase();
  const m = (mime || '').toLowerCase();
  if (fn.endsWith('.docx') || m.includes('wordprocessingml')) return 'word';
  if (fn.endsWith('.pptx') || m.includes('presentationml')) return 'ppt';
  if (fn.endsWith('.xlsx') || m.includes('spreadsheetml')) return 'excel';
  if (fn.endsWith('.pdf') || m.includes('pdf')) return 'pdf';
  if (/\.(png|jpg|jpeg|webp)$/i.test(fn) || m.startsWith('image/')) return 'image';
  return 'other';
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
            files.push({
              id,
              material_id: typeof parsed.material_id === 'string' ? parsed.material_id : undefined,
              title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : fileName,
              file_name: fileName,
              file_kind: normalizeFileKind(parsed.file_kind, fileName, parsed.mime_type),
              mime_type: typeof parsed.mime_type === 'string' ? parsed.mime_type : 'application/octet-stream',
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
