// M145: Pure logic for "3-Second High-EQ Parent WeChat Reply"
// Detects which student a parent message refers to, classifies the parent's intent,
// and weaves REAL recent student facts into 3 zero-cliché human tones:
//   1. 温暖鼓励版 (warm)
//   2. 客观专业版 (objective)
//   3. 礼貌守边界版 (boundary)
// Privacy invariant: NEVER mentions other students' names or sensitive class rankings.
// Zero React Native imports — directly testable under `node --test`.

export type ParentIntentKind =
  | 'score_worry'
  | 'homework_help'
  | 'leave_request'
  | 'behavior_or_seat'
  | 'complaint_boundary'
  | 'thanks_praise'
  | 'general';

export interface ParentReplyStudentCandidate {
  studentId?: string | null;
  name: string;
  className?: string | null;
}

export interface ParentReplyEvidenceContext {
  strengths?: readonly string[];
  concerns?: readonly string[];
  recentObservation?: string | null;
  recentScoreHint?: string | null;
  suggestedActions?: readonly string[];
}

export interface ParentReplyOption {
  id: 'warm' | 'objective' | 'boundary';
  title: string;
  tagline: string;
  text: string;
}

export function detectStudentFromParentMessage<T extends ParentReplyStudentCandidate>(
  rawMessage: string,
  students: readonly T[],
): T | null {
  const clean = String(rawMessage || '').trim();
  if (!clean || students.length === 0) return null;

  // Sort by name length descending so 3-char names match before 2-char prefixes
  const sorted = [...students]
    .filter((s) => s.name && s.name.trim().length >= 2)
    .sort((a, b) => b.name.trim().length - a.name.trim().length);

  for (const stu of sorted) {
    const name = stu.name.trim();
    if (clean.includes(name)) return stu;
  }

  // Fallback: match given name ("小X" or last 2 chars of 3-char Chinese name) when accompanied by parent cue
  const hasParentCue = /(?:家长|妈妈|爸爸|奶奶|爷爷|我家|孩子|儿子|女儿|请假)/u.test(clean);
  if (hasParentCue) {
    for (const stu of sorted) {
      const name = stu.name.trim();
      if (name.length >= 3) {
        const given = name.slice(1);
        if (clean.includes(given)) return stu;
      }
    }
  }
  return null;
}

export function detectParentIntent(rawMessage: string): ParentIntentKind {
  const s = String(rawMessage || '').trim();
  if (/(?:请假|发烧|感冒|不舒服|医院|迟到|接一下|晚点到|病假|事假)/u.test(s)) {
    return 'leave_request';
  }
  if (/(?:太晚|作业太多|负担|投诉|凭什么|不公平|针对|质疑|批评太重|受不了|压力太大)/u.test(s)) {
    return 'complaint_boundary';
  }
  if (/(?:座位|同桌|换座|欺负|吵架|矛盾|分心|走神|说话|纪律)/u.test(s)) {
    return 'behavior_or_seat';
  }
  if (/(?:退步|考砸|成绩|分数|没考好|下滑|不及格|怎么提高|补习|基础差)/u.test(s)) {
    return 'score_worry';
  }
  if (/(?:作业|这道题|不会做|订正|错题|怎么辅导|带回去|忘了带)/u.test(s)) {
    return 'homework_help';
  }
  if (/(?:谢谢|辛苦|感谢|太好了|开心|表扬)/u.test(s)) {
    return 'thanks_praise';
  }
  return 'general';
}

export function getParentIntentLabel(intent: ParentIntentKind): string {
  switch (intent) {
    case 'leave_request':
      return '请假 / 身体情况';
    case 'score_worry':
      return '成绩波动与提分咨询';
    case 'homework_help':
      return '作业与在家辅导';
    case 'behavior_or_seat':
      return '座位与同伴相处';
    case 'complaint_boundary':
      return '情绪安抚与规则边界';
    case 'thanks_praise':
      return '致谢与正向互动';
    default:
      return '日常家校沟通';
  }
}

function cleanFactSnippet(raw: string | null | undefined, maxLen = 46): string {
  const text = String(raw || '')
    .replace(/\s+/g, ' ')
    .replace(/(?:全班第\s*\d+\s*名?|排名第?\s*\d+|倒数第?\s*\d+)/gu, '')
    .trim();
  if (!text) return '';
  return text.length > maxLen ? `${text.slice(0, maxLen)}…` : text;
}

export function buildThreeToneParentReplies(params: {
  messageText: string;
  studentName?: string | null;
  intent?: ParentIntentKind;
  context?: ParentReplyEvidenceContext | null;
}): ParentReplyOption[] {
  const name = (params.studentName || '').trim();
  const salutation = name ? `${name}家长您好，` : '家长您好，';
  const childRef = name || '孩子';
  const intent = params.intent || detectParentIntent(params.messageText);

  const strength = cleanFactSnippet(params.context?.strengths?.[0]);
  const concern = cleanFactSnippet(params.context?.concerns?.[0]);
  const obs = cleanFactSnippet(params.context?.recentObservation);
  const actionTip = cleanFactSnippet(params.context?.suggestedActions?.[0]);

  const strengthClause = strength
    ? `其实${childRef}最近也有挺让人欣慰的地方，比如「${strength}」。`
    : obs
      ? `近期在学校观察到${childRef}「${obs}」。`
      : '';
  const focusClause = concern
    ? `目前最需要一起盯一下的是「${concern}」这一块`
    : '现阶段主要把基础步骤和审题习惯稳住';
  const tipClause = actionTip
    ? `在家可以试试：${actionTip}。`
    : '这周在家每天抽 10 分钟把当天错题盖住答案重做一遍，效果会很明显。';

  if (intent === 'leave_request') {
    return [
      {
        id: 'warm',
        title: '温暖鼓励版',
        tagline: '先关心身体，让家长安心',
        text: `${salutation}消息收到啦！孩子身体最要紧，请先安心照顾${childRef}好好休息、多喝温水。今天课堂的重点笔记和作业我会帮着留一份，等身体恢复舒服了再慢慢补上，完全不用着急～`,
      },
      {
        id: 'objective',
        title: '客观专业版',
        tagline: '确认登记 + 同步功课安排',
        text: `${salutation}请假已收到并做好考勤备注。今天课堂主要推进新课基础例题，相关电子笔记或作业单稍后我整理好发您参考；请优先以休息康复为主，返校后我再抽空帮${childRef}把关键点顺一遍。`,
      },
      {
        id: 'boundary',
        title: '礼貌守边界版',
        tagline: '清晰提醒请假流程与返校报备',
        text: `${salutation}收到，已登记今日请假。祝${childRef}早日康复！如涉及连续请假或返校复课，麻烦按学校要求提前在班务通道报备一声，具体功课安排等工作时间我再统一同步给您。`,
      },
    ];
  }

  if (intent === 'score_worry') {
    return [
      {
        id: 'warm',
        title: '温暖鼓励版',
        tagline: '先托住焦虑，带出真实亮点',
        text: `${salutation}特别理解您的担心，一次小波动千万别太焦虑。${strengthClause}现在暴露出来其实是好事，说明找到了提分抓手——${focusClause}。在学校我这周上课也会多留意提问鼓励，咱们一起稳扎稳打，不用给${childRef}太大压力～`,
      },
      {
        id: 'objective',
        title: '客观专业版',
        tagline: '直指薄弱点 + 给出落地抓手',
        text: `${salutation}结合近期作业和小测情况看，${childRef}的波动主要不是态度问题，而是${focusClause}。${strengthClause}${tipClause}接下来 1—2 周我们在校也会做同类题回炉抽查，有进展我及时跟您同步。`,
      },
      {
        id: 'boundary',
        title: '礼貌守边界版',
        tagline: '温和不内耗，约工作时间细聊',
        text: `${salutation}您的关切我完全收到。学习成绩是阶段性螺旋上升的过程，目前我已经把${childRef}的薄弱环节记入课堂关注清单，会在校内按教学节奏重点跟进。如果您想进一步细聊具体卷面，咱们可以约个工作日课余时间简短沟通 5 分钟。`,
      },
    ];
  }

  if (intent === 'homework_help') {
    return [
      {
        id: 'warm',
        title: '温暖鼓励版',
        tagline: '肯定孩子肯思考，缓解辅导火气',
        text: `${salutation}辛苦您晚上陪着看作业啦！${childRef}遇到卡壳愿意问出来就很棒。${strengthClause}今晚这道题如果实在卡住，先让孩子把读懂的条件圈出来留白也没关系，不用熬太晚；明天到校我当面用 2 分钟把思路点透就行～`,
      },
      {
        id: 'objective',
        title: '客观专业版',
        tagline: '明确核对重点 + 在家引导方法',
        text: `${salutation}收到！这道题建议先引导${childRef}回到课本例题找对应条件，自己试着把第一步列出来，错在哪儿正好暴露卡点。${focusClause ? `另外平时可以多留意「${concern || '审题与规范步骤'}」。` : ''}明天批改时我会重点看${childRef}的这一题并当面讲评。`,
      },
      {
        id: 'boundary',
        title: '礼貌守边界版',
        tagline: '鼓励独立完成 + 避免晚间过度答疑',
        text: `${salutation}晚上好，孩子先自己独立思考写出能想到的一步就好，做不出的打个问号留到明天课堂统一讲解，这样我能更准确掌握全班真实卡点。太晚了让${childRef}先按时休息保证明天听课精神，明天在校我来跟进处理。`,
      },
    ];
  }

  if (intent === 'behavior_or_seat') {
    return [
      {
        id: 'warm',
        title: '温暖鼓励版',
        tagline: '同理接住，温和表态会留意',
        text: `${salutation}谢谢您第一时间告诉我！${childRef}在校的心情和听课状态我一直挺上心的。${strengthClause}您说的这个情况我记下了，明天上课我会自然留意观察一下周围互动，用保护孩子自尊的方式温和调整处理，请放心～`,
      },
      {
        id: 'objective',
        title: '客观专业版',
        tagline: '先核实情况 + 说明班级统筹原则',
        text: `${salutation}情况已了解。明天我会先在课堂和课间客观观察并分别了解一下具体情况。班级座位与小组编排一般会综合身高、视力、课堂专注度与互助搭档整体轮换，确认实际影响后我会按班级规则妥善协调，有结果再反馈给您。`,
      },
      {
        id: 'boundary',
        title: '礼貌守边界版',
        tagline: '守住班级公平规则，不临时乱调',
        text: `${salutation}感谢您的反馈。每个孩子的听课体验我们都会认真对待，明天我会在校核实了解。同时因为全班座位和纪律调整需要兼顾整体公平与定期轮换规则，我会基于校内实际观察统一统筹处理，也请家长配合多引导${childRef}学习积极沟通。`,
      },
    ];
  }

  if (intent === 'complaint_boundary') {
    return [
      {
        id: 'warm',
        title: '温暖鼓励版',
        tagline: '先降火共情，站在同一阵营',
        text: `${salutation}完全能感受到您这会儿心里着急，咱们目标其实完全一致，都是希望${childRef}学得扎实又舒心。${strengthClause}您提的建议我认真记下了，明天我先结合${childRef}在校的真实状态复盘一下，看看怎么调整对孩子最合适。`,
      },
      {
        id: 'objective',
        title: '客观专业版',
        tagline: '就事论事，说明教学依据',
        text: `${salutation}您的反馈已收到。本次教学/作业安排主要是面向全班现阶段进度与${focusClause}来设计的，出发点是帮孩子把基础打牢。针对${childRef}目前的完成节奏，如果确实耗时偏长，明天我可以适当做分层微调，把精力集中在最核心的几道题上。`,
      },
      {
        id: 'boundary',
        title: '礼貌守边界版',
        tagline: '不卑不亢，约正式时段理性沟通',
        text: `${salutation}理解您的情绪，文字交流容易有信息偏差，也怕耽误您和孩子休息。关于教学进度和班级管理要求我们会按学校规范统一执行；针对${childRef}个人的适配问题，方便的话咱们约明天工作时间电话沟通 5 分钟，把具体诉求理清最有效率。`,
      },
    ];
  }

  if (intent === 'thanks_praise') {
    return [
      {
        id: 'warm',
        title: '温暖鼓励版',
        tagline: '把功劳分给孩子与家长',
        text: `${salutation}您太客气啦！这也是${childRef}自己肯努力，加上家里一直配合支持的结果。${strengthClause}孩子有这点劲头特别难得，咱们一起把这份好状态稳稳接住～`,
      },
      {
        id: 'objective',
        title: '客观专业版',
        tagline: '感谢认可 + 顺带给下步小建议',
        text: `${salutation}谢谢您的认可与配合！${strengthClause}接下来这阶段继续保持节奏，${tipClause}有需要同步的情况我随时给您留言。`,
      },
      {
        id: 'boundary',
        title: '礼貌守边界版',
        tagline: '简洁得体收尾',
        text: `${salutation}应该的，家校同心孩子进步才最快。感谢您的信任与支持，有需要沟通的地方工作时间随时联系～`,
      },
    ];
  }

  // General fallback
  return [
    {
      id: 'warm',
      title: '温暖鼓励版',
      tagline: '亲切自然，带具体近况',
      text: `${salutation}消息收到啦！${strengthClause}关于您提到的情况我都记在心上了，明天在校我会多留意一下${childRef}的状态，有新进展及时跟您说一声，请放心～`,
    },
    {
      id: 'objective',
      title: '客观专业版',
      tagline: '清晰回应 + 给出后续节点',
      text: `${salutation}已收到您的留言。${strengthClause}结合近期情况，${focusClause}。${tipClause}明天我会在校同步跟进确认，有需要配合的地方再具体联系您。`,
    },
    {
      id: 'boundary',
      title: '礼貌守边界版',
      tagline: '温和简洁，留出休息边界',
      text: `${salutation}收到，您反馈的情况我已记录。为保证信息核对准确，明天工作时间我在校了解确认后再给您准确回复，祝您晚安～`,
    },
  ];
}
