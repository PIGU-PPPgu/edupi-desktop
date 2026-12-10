// M88-B: Pure 1-tap follow-up tweak chip builder for generated teaching document cards.
// Shown ONLY on the latest completed assistant message with a printable/editable doc card
// so teachers can tweak PDF/Word/PPT deliverables in a single thumb tap without retyping.

export type DocQuickTweakIcon =
  | 'rectangle.split.2x1'
  | 'checkmark.seal'
  | 'doc.text'
  | 'bookmark'
  | 'doc.richtext'
  | 'text.alignleft'
  | 'text.badge.checkmark'
  | 'text.bubble';

export interface DocQuickTweakChip {
  id: string;
  label: string;
  icon: DocQuickTweakIcon;
  prompt: string;
}

export interface DocQuickTweakFileLike {
  file_name?: string;
  format?: string;
  mime_type?: string;
  title?: string;
}

function detectPrimaryDocKind(files: readonly DocQuickTweakFileLike[]): 'pdf' | 'docx' | 'pptx' | null {
  for (const f of files) {
    const fmt = String(f.format || '').trim().toLowerCase();
    const fname = String(f.file_name || '').trim().toLowerCase();
    const mime = String(f.mime_type || '').trim().toLowerCase();
    if (fmt === 'pdf' || fname.endsWith('.pdf') || mime === 'application/pdf') return 'pdf';
    if (
      fmt === 'docx' ||
      fmt === 'word' ||
      fname.endsWith('.docx') ||
      mime.includes('wordprocessingml')
    ) {
      return 'docx';
    }
    if (
      fmt === 'pptx' ||
      fmt === 'ppt' ||
      fname.endsWith('.pptx') ||
      mime.includes('presentationml')
    ) {
      return 'pptx';
    }
  }
  return null;
}

export function buildDocQuickTweaks(files: readonly DocQuickTweakFileLike[]): DocQuickTweakChip[] {
  if (!Array.isArray(files) || files.length === 0) return [];
  const kind = detectPrimaryDocKind(files);
  if (!kind) return [];

  const firstTitle = String(files[0]?.title || '').trim().slice(0, 28);
  const docRef = firstTitle ? `《${firstTitle}》` : '刚才这份文件';

  if (kind === 'pdf') {
    return [
      {
        id: 'a3_two_col',
        label: '改 A3 双栏',
        icon: 'rectangle.split.2x1',
        prompt: `把${docRef}改成 A3 双栏带密封线的学校黑白印刷版 PDF，直接重新排版。`,
      },
      {
        id: 'teacher_key',
        label: '补教师解析版',
        icon: 'checkmark.seal',
        prompt: `把${docRef}补充一份带完整解题步骤与标准答案的教师解析版 PDF，直接生成。`,
      },
      {
        id: 'to_word',
        label: '换 Word 可编辑版',
        icon: 'doc.text',
        prompt: `把${docRef}按相同内容与纯黑白版式另存一份 Word (.docx) 可编辑版，直接生成。`,
      },
      {
        id: 'remember_style',
        label: '记住这个版式',
        icon: 'bookmark',
        prompt: '以后同类文档都按刚才这个版式、字号和留白习惯默认排版，帮我记住这个版式偏好。',
      },
    ];
  }

  if (kind === 'docx') {
    return [
      {
        id: 'to_pdf',
        label: '转黑白印刷 PDF',
        icon: 'doc.richtext',
        prompt: `把${docRef}按我的默认排版规范重排成学校黑白印刷级 PDF，直接生成。`,
      },
      {
        id: 'teacher_key',
        label: '补教师解析版',
        icon: 'checkmark.seal',
        prompt: `把${docRef}补充一份带完整解析与答案的教师版 PDF，直接生成。`,
      },
      {
        id: 'more_blank',
        label: '解答题多留空行',
        icon: 'text.alignleft',
        prompt: `把${docRef}里的解答题和计算题各多留 3 行空白（不画横线、不加解：），直接重新生成。`,
      },
      {
        id: 'remember_style',
        label: '记住这个版式',
        icon: 'bookmark',
        prompt: '以后同类文档都按刚才这个版式和留白习惯默认排版，帮我记住这个版式偏好。',
      },
    ];
  }

  return [
    {
      id: 'tighter_slides',
      label: '文字再精简一版',
      icon: 'text.badge.checkmark',
      prompt: `把${docRef}每页要点再精简一版（每页不超过 4 条短句），直接重新生成 PPT。`,
    },
    {
      id: 'add_notes',
      label: '补演讲者讲稿',
      icon: 'text.bubble',
      prompt: `给${docRef}每页补充口语化的课堂讲稿备注，直接重新生成 PPT。`,
    },
    {
      id: 'remember_style',
      label: '记住这个风格',
      icon: 'bookmark',
      prompt: '以后制作同类教学 PPT 都按刚才这个排版风格和字数节奏默认输出，帮我记住偏好。',
    },
  ];
}
