// Plain-language ("说人话版") in-app release notes & "What's New" build tracker
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';

function resolveInstalledAppVersion(): string {
  const nativeVer = (Constants as unknown as { nativeAppVersion?: string | null }).nativeAppVersion;
  return (nativeVer || Constants.expoConfig?.version || '1.0.0').trim();
}

function resolveInstalledAppBuild(): number {
  const nativeBuild = (Constants as unknown as { nativeBuildVersion?: string | null }).nativeBuildVersion;
  const cfgBuild =
    Constants.expoConfig?.ios?.buildNumber ??
    (Constants.expoConfig?.android?.versionCode != null
      ? String(Constants.expoConfig.android.versionCode)
      : '');
  const candidates = [nativeBuild, cfgBuild];
  for (const raw of candidates) {
    const parsed = Number.parseInt(String(raw || '').trim(), 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 72;
}

export const CURRENT_APP_VERSION = resolveInstalledAppVersion();
export const CURRENT_APP_BUILD = resolveInstalledAppBuild();

const LAST_SEEN_BUILD_KEY = 'edupi_last_seen_release_build_v1';
const DISMISSED_SERVER_BUILD_KEY = 'edupi_dismissed_update_build_v1';

export interface ReleaseHighlight {
  icon: string;
  title: string;
  desc: string;
}

export interface ReleaseNoteEntry {
  build_number: number;
  version: string;
  date: string;
  title: string;
  summary: string;
  highlights: ReleaseHighlight[];
}

export const LOCAL_RELEASE_NOTES: readonly ReleaseNoteEntry[] = [
  {
    build_number: 72,
    version: '1.0.0',
    date: '2026-12-09',
    title: '学生家校谈话 10 秒速览、每周班务小结一键 PDF 及弱网离线自动补传上线',
    summary:
      '学生档案页新增「家长谈话速览」，谈前 10 秒看清近 30 天亮点、关注点、积分与先扬后抑三步提纲，谈后记一句即可写入档案并自动建 7 天后复查待办；每周班务小结支持一键导出 A4 PDF；批量班务录入、周报待办、积分加减、值日打卡与谈话记录均支持弱网本地暂存、联网后幂等自动补传。',
    highlights: [
      {
        icon: 'sparkles',
        title: '学生家校谈话 10 秒速览与谈后一句落库',
        desc: '在学生详情页的「家校」页签或顶部入口一键打开，无需等待即可查看近 30 天亮点、关注项、积分与智学网薄弱点，附先扬后抑三步提纲和谈前/谈后草稿（仅复制，不自动发送）；谈完记一句可直接落库并勾选自动建 7 天后复查待办。',
      },
      {
        icon: 'doc.richtext',
        title: '每周班务小结一键导出 A4 PDF',
        desc: '在「本周班务小结」顶栏新增「导出 PDF」按钮，可将当前周次与班级的汇总报告排成清晰 A4 文档，直接打印或分享。',
      },
      {
        icon: 'icloud.and.arrow.up',
        title: '五类班务与家校操作支持弱网暂存与自动补传',
        desc: '在教学楼信号弱或电梯里提交批量班务、周报转待办、加减分、值日打卡或家校谈话记录时，自动暂存到本地待补传队列并在恢复联网后幂等同步，不丢失、不重复。',
      },
    ],
  },
  {
    build_number: 71,
    version: '1.0.0',
    date: '2026-12-08',
    title: '新增数据源连接健康与智学网一键续期、拍照批量录入及全班期末评语 A4 PDF 导出',
    summary:
      '当智学网登录态过期或本机感知超过 24 小时未上报时，首页直接弹出按周去重的续期入口并在扫码后自动消除；「一句话记多件事」新增拍照与相册选图识别批量录入（同样过花名册与同名校验）；期末评语支持一键导出全班 A4 排版 PDF；云端核心契约同步对齐 Core 9575dccd 多学科随访。',
    highlights: [
      {
        icon: 'antenna.radiowaves.left.and.right',
        title: '数据源连接健康与智学网一键续期',
        desc: '在「积累」页新增精简数据源状态卡，智学网、菁优、21世纪教育、电脑文件夹、钉钉与飞书状态一眼看清；智学网过期时首页出现一键扫码续期条（每周最多提醒一次，扫码成功后自动消除）。',
      },
      {
        icon: 'camera.viewfinder',
        title: '拍照 / 选图识别批量录入班务',
        desc: '在首页「+ 速记 → 一句话记多件事」新增拍照与相册入口，拍下作业登记表、小测分数单或请假条即可自动提取多条学生记录，经过真实花名册与跨班同名校验后勾选写入。',
      },
      {
        icon: 'doc.richtext',
        title: '全班期末评语一键导出 A4 PDF',
        desc: '评语工作台顶栏新增「导出 PDF」按钮，支持选择仅导出已定稿或全部已起草评语，自动排版为清晰 A4 汇总页，可直接打印或通过系统分享发送。',
      },
    ],
  },
  {
    build_number: 70,
    version: '1.0.0',
    date: '2026-12-07',
    title: '新增每周班务小结与下周行动单，连接器与 MCP 凭据升级 AES-256-GCM 静态加密',
    summary:
      '班务页新增「本周班务小结」随时查阅，周五至周日首页自动出现可关闭的周末小结横幅；无需等待大模型，一页汇总本周观察、积分、值日、师徒打卡、逾期任务与待办消息，支持脱敏班会要点、先扬后抑家长草稿复制、一键存入评语素材与幂等生成下周待办。',
    highlights: [
      {
        icon: 'calendar.badge.clock',
        title: '一页看清本周班务与下周行动单',
        desc: '自动汇总最近 7 天学生观察、积分增减、值日公平度与师徒打卡，支持切换本周/上周与按班级筛选；下周行动单可单条或一键全部转为待办，重复点击自动去重。',
      },
      {
        icon: 'person.2.wave.2',
        title: '先扬后抑家长草稿与零姓名班会要点',
        desc: '重点关注学生自动附带近 30 天正向表现与温和/客观两版草稿（仅复制，不自动发送），表扬榜与评语素材可一键追加到期末评语且不覆盖已定稿内容；班会/家长会要点强制脱敏，杜绝学生姓名露出。',
      },
      {
        icon: 'lock.shield',
        title: '连接器与 MCP 凭据静态加密存储',
        desc: '云端题库、智学网、通知连接器与远程 MCP 服务凭据全面升级为字段级 AES-256-GCM 加密落库，客户端仅返回脱敏掩码，同时完整兼容历史连接数据。',
      },
    ],
  },
  {
    build_number: 69,
    version: '1.0.0',
    date: '2026-12-07',
    title: '一句话/语音拆解多条班务录入上线，钉钉与文件提醒直接附带代办成品',
    summary:
      '首页「+ 速记」新增「一句话记多件事」，支持打字或语音一次拆成学生观察、积分、值日替班、师徒打卡与截稿待办并联动建议卡；同时为首页钉钉、电脑文件夹与智学网提醒补齐展开式代办成品（核对要点、受众区分草稿与幂等一键转待办）。',
    highlights: [
      {
        icon: 'sparkles',
        title: '一句话 / 语音同时记多件班务',
        desc: '在首页「+ 速记」顶部进入，说或写一句口语即可毫秒级拆成观察、加减分（支持「各扣 1 分」与小组分）、值日替班、师徒打卡与截稿待办；预览卡可勾选、微调分值，跨班同名会提示先选班级绝不串档。',
      },
      {
        icon: 'lightbulb',
        title: '写入即联动换座与家长草稿建议',
        desc: '确认写入后自动串联班务联想，遇到同桌连续讲话、连续扣分或值日缺席会立即弹出建议卡，可直接一键换座、建复查待办、存评语素材或复制草稿（仅复制，不自动发送）。',
      },
      {
        icon: 'doc.text.magnifyingglass',
        title: '钉钉与文件提醒展开即用代办成品',
        desc: '点开首页提醒或「待准备」列表中的条目，即可查看截止/逾期标签、1–3 条核对要点与按受众区分的草稿（区分教师自办回复附言与家长群通知），支持复制草稿、幂等「转待办并完成」与按来源筛选。',
      },
    ],
  },
  {
    build_number: 68,
    version: '1.0.0',
    date: '2026-12-07',
    title: '首页文件、消息与待办提醒勾选即隐藏，重启与刷新不再重复弹出',
    summary:
      '全面修复首页各类提醒在勾选或标记已处理后仍停留、标题计数不更新或重启 App 后再次出现的问题；为文件/消息提醒、时间线截止标签和待处理提醒补齐一键已处理入口，并将本地忽略记录持久化存储（退出或切换账号自动清空）。',
    highlights: [
      {
        icon: 'checkmark.circle',
        title: '已处理文件与标题计数实时同步',
        desc: '今日文件点击已交或跳过后立即从首页隐藏（请求失败自动恢复），顶部「几项待交 · 几份文件」与来源计数同步更新；强刷今日安排时保留所有已处理记录。',
      },
      {
        icon: 'bell.slash',
        title: '文件/消息提醒与截止标签一键已处理',
        desc: '钉钉与电脑文件夹提醒行新增 ✓ 按钮、时间线截止标签新增 × 按钮；点「待准备」胶囊可展开列表单条或批量标记已处理，旧版提醒也能精准消掉不再复活。',
      },
      {
        icon: 'tray',
        title: '重启后不复活，提醒箱默认收起已处理',
        desc: '主动提醒卡片与剪贴板群通知的忽略状态改存本地安全存储（剪贴板仅存短哈希，不存原文），退出或切换账号时自动清理；关闭普通提醒卡片同步写回云端已读，提醒箱默认折叠已处理分组。',
      },
    ],
  },
  {
    build_number: 67,
    version: '1.0.0',
    date: '2026-12-06',
    title: '「录入即思考」隐形副班主任上线，同机退出切号隔离加固与零外挂先交成品',
    summary:
      '随手记下学生观察、调整积分、打卡师徒或值日后，立即关联近 14 天记录与座位表给出换座建议、「先扬后抑」家长草稿和跟进待办；未绑定外部题库或学情服务时不再卡死报错，直接先交诚实标注的成品；同步加固同机退出与切换账号时的本地缓存、离线队列与凭证清理。',
    highlights: [
      {
        icon: 'sparkles',
        title: '录入即思考：轻量联想建议卡',
        desc: '记录学生观察、积分加减、值日备注或师徒打卡后，首次普通记录静默不打扰；遇到同桌连犯、连续扣分/表扬或值日失衡时，非阻塞弹出建议卡，提供 Top-2 换座方案、3 天后复查待办、评语素材沉淀与可复制家长草稿（仅复制，不自动发送）。',
      },
      {
        icon: 'doc.text.magnifyingglass',
        title: '通知自动抓截止日，未绑题库先交成品',
        desc: '解析学校通知自动提取截止日期与需收齐材料并备好家长群通知草稿；学校未购买菁优网或 21 世纪教育时不再空跑报错，1 句话提示可绑定后直接基于手头材料或 AI 拟题并验算先交成品（诚实标注「AI 拟题，发前请核对」）。',
      },
      {
        icon: 'lock.shield',
        title: '同机退出与切号隔离加固',
        desc: '退出或切换账号时自动注销本机推送、清空本地缓存、离线队列、预览临时文件与小组件快照；万事留痕凭证按账号分域存储，第三方登录内置网页启用隐私会话，避免同机跨账号残留。',
      },
      {
        icon: 'folder.badge.gearshape',
        title: '全工作区云空间自动索引',
        desc: '每位受邀新教师的独立云空间均支持自动增量索引与重复文件统计，严格按工作区隔离，互不可见。',
      },
    ],
  },
  {
    build_number: 66,
    version: '1.0.0',
    date: '2026-12-05',
    title: '全站去重与真页码翻页，排座底部折叠框、沙箱定制、师徒提问与 AI 评语/成长档案上线',
    summary:
      '清理班级、班务、积累重复入口，全 App 列表统一改为上一页/页码/下一页；重做排座支持 2–6 列自定义布局与底部可上拉折叠抽屉；新增按工作区隔离的界面自定义与小派全局控制、可选「师徒提问」记录、AI 单人/批量写评语、万事留痕学生成长档案整合，以及新出题自动避开 30 天内已练旧卷。',
    highlights: [
      {
        icon: 'rectangle.grid.3x2',
        title: '排座重做：底部折叠框与 2–6 列自定义布局',
        desc: '点选学生不再弹出全屏遮挡弹窗，绿/红框换座建议保持可见，底部小条支持上拉展开 Top 5 理由与内联确认；支持小组围坐/排桌、2–6 列、1/2/4/5/6/8 人、保留原序迁移、待入座池，新班需先定布局再排座，同步座位会先提示确认。',
      },
      {
        icon: 'slider.horizontal.3',
        title: '全站入口去重、真页码翻页与沙箱自定义',
        desc: '座位归入「班级」，积分/值日/作业联动/评语/家长会归入「班务」，云空间归入「积累」；所有列表改为真实页码翻页；「每日高频」支持自定义显示数量（2–8）、顺序与可选模块，也可直接让小派调整。',
      },
      {
        icon: 'person.2',
        title: '可选定制模块：小组「师徒提问」记录',
        desc: '复用座位分组设置小师傅与小徒弟，一键记录师傅帮扶、徒弟提问（可填题号）与师傅查作业，支持可选联动积分（撤销同步回退）与写入评语素材；新加入教师默认关闭。',
      },
      {
        icon: 'doc.richtext',
        title: 'AI 自动写评语与万事留痕成长档案整合',
        desc: '评语支持单人/批量 AI 生成（每批 5 人、自动跳过已定稿）、换种句式与证据偏少提示；学生档案页新增「档案」页签，汇聚 6 维完整度、5 类成长时间线、师徒记录与一键导出 PDF，学期成长档案支持预检、新建与整班/单生 PDF 下载。',
      },
      {
        icon: 'sparkles',
        title: '出题避开近期已练旧题',
        desc: '新建作业/周测/随堂测优先从题库检索新题，云空间检索自动标注 30 天内已发练习卷与日期，仅做查重排除而不静默复用旧卷。',
      },
    ],
  },
  {
    build_number: 65,
    version: '1.0.0',
    date: '2026-12-05',
    title: '新增页面异常自动上报编号，同步专属 LaTeX 双版 PDF 与自动索引',
    summary:
      '页面遇到渲染异常时自动脱敏上报错误堆栈并显示短错误编号；配合云端更新，19 项已同步教学规范自动生效，支持一键编译学生版与教师解析版双 PDF、规范教案与紧凑选择题版式。',
    highlights: [
      {
        icon: 'exclamationmark.shield',
        title: '页面异常自动上报与错误编号',
        desc: '遇到「页面遇到了一点小问题」或全局 JS 异常时自动脱敏上报堆栈并按指纹去重，界面展示可复制的短错误编号，方便直接定位具体组件行。',
      },
      {
        icon: 'doc.on.doc',
        title: '专属 LaTeX 模板同源双版 PDF',
        desc: '云端 19 项教学规范不再被内置规则隐藏，支持直接编译 edupi-exam、edupi-handout（学生版 + 教师解析版双 PDF）与 edupi-lessonplan（自动核对课时分钟数）。',
      },
      {
        icon: 'list.bullet.rectangle',
        title: '修复选择题留白过大与模型空响应',
        desc: '选择题不再误插大段解答空白，填空题留白收紧；优化 DeepSeek 结构化规划输出与空白 PDF 拦截。',
      },
      {
        icon: 'arrow.triangle.2.circlepath',
        title: '云空间自动增量索引与每日备份',
        desc: '新生成或上传的 PDF/Word 每 15 分钟自动纳入检索，每日凌晨自动加密备份到云存储，本机钉钉待办/日程定时同步。',
      },
    ],
  },
  {
    build_number: 64,
    version: '1.0.0',
    date: '2026-12-04',
    title: '新增「作业联动」与「云空间」，修复文件预览与试卷公式问题',
    summary:
      '修复文件预览缺少返回按钮的问题；修复上传 Word 试卷公式丢失与未默认输出印刷版 PDF 的问题；新增「作业联动」与「云空间」两个独立页面。',
    highlights: [
      {
        icon: 'eye',
        title: '文件预览常显返回与分享按钮',
        desc: '修复原生文件预览全屏后无返回按钮的问题，顶部常驻返回与系统分享入口。',
      },
      {
        icon: 'doc.richtext',
        title: '修复 Word 试卷公式丢失与默认 PDF 输出',
        desc: '上传 Word 试卷时完整保留数学公式，出卷与巩固练习默认按黑白留白版式输出印刷版 PDF。',
      },
      {
        icon: 'arrow.triangle.branch',
        title: '新增「作业联动」页',
        desc: '扫完智学网自动抓取缺交与待订正名单，支持一键联动班级积分（可撤销）、生成变式卷 PDF、复制家长一对一提醒草稿、追加评语证据与刷新家长会零姓名快照。',
      },
      {
        icon: 'icloud',
        title: '新增「云空间」页',
        desc: '统一查看空间配额与重复文件节省统计，支持题目、知识点、公式与文件名全文检索，以及回收站恢复与自动备份状态查看。',
      },
    ],
  },
  {
    build_number: 63,
    version: '1.0.0',
    date: '2026-12-04',
    title: '新增 5 项手机端班务工具，同步全部 19 项教学规范',
    summary: '手机端新增积分、值日、排座、评语审校与家长会提词 5 项班务工具（已同步 703 班数据）；云端补齐其余 11 项教学技能至 19 项；同步修复印刷版 PDF 默认输出与 Word 公式在系统预览中的显示问题。',
    highlights: [
      {
        icon: 'star.circle',
        title: '班级积分与值日轮岗',
        desc: '支持个人与全组快捷加减分、撤销、奖品兑换（只扣可用余额，不减累计荣誉分）及小组均分排行；值日支持一键打卡与点按调班互换。',
      },
      {
        icon: 'rectangle.grid.3x2',
        title: '座位编排与评语审校',
        desc: '点按学生按双方新邻座净收益显示绿/红框建议，默认隐藏 1–4 分层与名次；评语审校支持对照成长记录、实时错名/标签词/查重校验与一键复制。',
      },
      {
        icon: 'person.3',
        title: '家长会零姓名提词器与 19 项技能',
        desc: '家长会页面强制不含学生姓名，自动标注超过 14 天的旧数据并提供大字提词模式；云端已启用全部 19 项本地教学技能。',
      },
    ],
  },
  {
    build_number: 62,
    version: '1.0.0',
    date: '2026-12-04',
    title: '修复文件预览空白、默认禁自编题、同步本地技能',
    summary: '修复首页打开 PDF/Word 文件显示空白的问题；默认关闭 AI 自编题，优先从菁优网、21世纪教育和已有题卷检索；对话气泡直接显示本次调用的工具；同步本机最新 8 项教学规范；精简首页文案为纯事实标签。',
    highlights: [
      {
        icon: 'doc.text',
        title: '修复首页文件预览空白',
        desc: '首页弹窗支持直接下载、预览和分享原文件，并补充了 PDF/Word 正文预览。',
      },
      {
        icon: 'magnifyingglass',
        title: '默认不自编题，优先真实题库',
        desc: '出题和早间安排默认查菁优网、21世纪教育与已有题卷；拿不到原题正文时直接给链接和题型目录。',
      },
      {
        icon: 'list.bullet.rectangle',
        title: '统一四步排版流程并显示已调工具',
        desc: '随堂小练、作业和学案无论 PDF 或 Word 均走四步流程；回复顶部直接列出本次调用的工具标签。',
      },
    ],
  },
  {
    build_number: 61,
    version: '1.0.0',
    date: '2026-12-04',
    title: '全站文案更自然顺口，并修复早间自动提醒',
    summary: '删掉了界面里各种生硬的技术词和 AI 话术，改成老师日常顺手的说法；同时修好了服务器早上 06:15 提前备文件和 07:20 推送提醒的故障。',
    highlights: [
      {
        icon: 'text.bubble',
        title: '界面全部换成日常说法',
        desc: '首页改为「今日安排」，把原本生硬的按钮和提示都换成了老师日常顺手的说法。',
      },
      {
        icon: 'bell.badge.fill',
        title: '修复早间自动备文件与提醒推送',
        desc: '修好定时服务读取密钥的问题，之后每天上班前都会自动按课表、智学网和钉钉备好文件并准点发一条重点提醒。',
      },
    ],
  },
  {
    build_number: 60,
    version: '1.0.0',
    date: '2026-12-04',
    title: '首页上线「今日安排」，上班前提前备好文件',
    summary: '整合钉钉、固定周课表、智学网和电脑文件夹，每天上班前自动把今天要用的作业、学案或总结做好初稿；只提醒要紧事，支持一键下载传电脑或一句话修改。',
    highlights: [
      {
        icon: 'sunrise.fill',
        title: '打开就看今天的事和备好的文件',
        desc: '首页最上方直接列出今天的课和截止事项，以及已经备好的 PDF/Word 文件，不发没用的客套话。',
      },
      {
        icon: 'square.and.arrow.up',
        title: '下载传电脑 / 一句话微调',
        desc: '点一下直接隔空投送 AirDrop 或发微信文件传输助手到电脑修改；也可以直接点「一句话微调」让小派接着改。',
      },
      {
        icon: 'doc.on.clipboard',
        title: '复制钉钉通知就能自动安排',
        desc: '从钉钉复制群里的交表通知切回 App，会自动识别截止时间并提前做好初稿。',
      },
    ],
  },
  {
    build_number: 59,
    version: '1.0.0',
    date: '2026-12-03',
    title: '学案和作业排版升级，自动核对答案',
    summary: '做学案、分层作业和试卷时，会自动分步完成整理题目、核对答案、黑白排版和逐页检查；默认生成打印清晰的 PDF，也可以切换成公式可双击修改的 Word 文档。',
    highlights: [
      {
        icon: 'point.3.connected.trianglepath.dotted',
        title: '对话里实时查看制作进度',
        desc: '生成作业或学案时可以看到「整理题目 → 核对答案 → 排版 → 检查版面」的进度，做好后自动收起。',
      },
      {
        icon: 'function',
        title: '打印清晰的 PDF + 公式可改的 Word',
        desc: '默认按学校黑白格式排版（宋体、标准分式、计算题并排、大留白无横线）；需要 Word 时公式都能直接双击编辑。',
      },
      {
        icon: 'doc.text.magnifyingglass',
        title: '模板库支持切换格式与 A4 / A3 双栏',
        desc: '每套模板都可以单独设置默认用印刷版 PDF 还是 Word 文档，以及 A4 竖版或 A3 横向双栏。',
      },
    ],
  },
  {
    build_number: 58,
    version: '1.0.0',
    date: '2026-12-03',
    title: 'Word 纯黑白纯空行印刷引擎 × 分类「文档模板库」上线',
    summary: '彻底根治生成 Word 吞空行、解答题画横线、自带水印和花哨彩色标题问题；默认学校纯黑白印刷、纯空行留白且不加「解：」；新增独立分类「文档模板库」页面，支持一键上传 Word 原件自动提取页边距与空行数并设为本类默认。',
    highlights: [
      {
        icon: 'doc.richtext',
        title: '纯黑白学校印刷风 + 解答题纯空行零横线',
        desc: '云端排版引擎原生保留空行并支持 [[留白:N]]，自动剥离解答题独立横线转为真实空段落，默认不加「解：」、不加水印页眉，改稿支持题间空行与精确 0pt 段距。',
      },
      {
        icon: 'square.grid.2x2',
        title: '独立分类「文档模板库」与自动提炼',
        desc: '按学案、作业、试卷、教案、校本教研、通知 6 大分类管理专属模板；上传任意 .docx 原件自动读取实测页边距、字体与留白行数，一键设为本类默认。',
      },
      {
        icon: 'sparkles',
        title: '默认模板自动生效 + 一键带模板出稿',
        desc: '启用并设为默认后，和小派正常对话出学案、分层作业或模拟卷会自动锁定版式参数，无需反复重复沟通；也可在模板卡片上一键跳转聊天出稿。',
      },
    ],
  },
  {
    build_number: 57,
    version: '1.0.0',
    date: '2026-12-03',
    title: '课堂分析校本标准卡片视觉精修：移除侧边彩色竖条',
    summary: '移除了课堂分析中校本标准维度卡片左侧的 3px 彩色竖条，统一升级为四周对称极细描边卡片，视觉更克制耐看。',
    highlights: [
      {
        icon: 'rectangle.roundedtop',
        title: '校本标准维度卡片去侧边色条',
        desc: '改用四周统一极细描边与柔和表面，仅通过得分、等级徽标和细进度条清晰呈现评估状态。',
      },
    ],
  },
  {
    build_number: 56,
    version: '1.0.0',
    date: '2026-12-03',
    title: '修复长对话 24+ 条丢新消息 × 语音转写落框聚焦 × 弱网发送防吞气泡',
    summary: '彻底修复长对话超过 24 条后 AI 读不到最新提问的云端截断问题；加固聊天输入框麦克风语音转写自动落框与聚焦、新增云端 HTTP 语音识别兜底；弱网发送中断时先核对服务端是否已入库，杜绝「聊天框没显示但已发到服务器」现象，同时消除轮询并发堆积与 404 报错。',
    highlights: [
      {
        icon: 'text.bubble.fill',
        title: '长对话永远完整记住你的最新提问',
        desc: '云端历史上下文与消息拉取改为倒序取最新并正序回放，超过 24 条或 200 条的长会话再也不会截断丢掉新消息，早期万字旧附件自动瘦身提速。',
      },
      {
        icon: 'mic.badge.plus',
        title: '输入框语音转文字稳定落框 + 云端多路兜底',
        desc: '麦克风转写完成直接安全追加到输入框并自动拉起焦点，音频会话及时释放；云端新增千问 HTTP 语音转写兜底，大幅降低 502 转写失败率。',
      },
      {
        icon: 'wifi.exclamationmark',
        title: '弱网发后核对防吞气泡 + 轮询去重防堆积',
        desc: '网络抖动导致发送超时时先自动核对服务端是否已成功接收并同步展示气泡，不再误删聊天记录；深度语音通话发出后亦立即同步主聊天框。',
      },
    ],
  },
  {
    build_number: 55,
    version: '1.0.0',
    date: '2026-12-03',
    title: '根治长篇 Word 生成卡死 × 实时生成字数心跳 × 僵尸状态自动恢复',
    summary: '彻底修复长时间生成长试卷或教案 Word 时界面发烫卡死与中途断流的问题：端侧消除每秒高频轮询与灵动岛重复刷写风暴，云端单轮流式上限放宽至 3.5 分钟并支持每 1.8 秒实时汇报已生成字数，中途随时可点停止，异常断线 2 分钟自动兜底恢复。',
    highlights: [
      {
        icon: 'bolt.shield.fill',
        title: '消除长生成期间 iPhone 卡顿与请求风暴',
        desc: '全局后台状态与灵动岛/小组件同步全面节流去重，不再在流式生成时每秒触发十余次网络请求与原生桥接写入，手机全程丝滑。',
      },
      {
        icon: 'text.badge.checkmark',
        title: '长篇 Word / PPT / PDF 实时字数进度心跳',
        desc: '云端放宽长文档生成上限至 3.5 分钟并新增 45 秒静默看门狗，生成万字试卷期间在气泡和灵动岛实时展示已生成字数进度。',
      },
      {
        icon: 'arrow.clockwise.circle.fill',
        title: '断流自动恢复 + 已生成文件卡片保底',
        desc: '若遇极端网络波动导致云端中断，系统自动解除卡死状态并提示重试；且旧会话不再误调原位改卷浪费轮次，直接高效出卷。',
      },
    ],
  },
  {
    build_number: 54,
    version: '1.0.0',
    date: '2026-12-03',
    title: 'Word 原卷原位无损精排 × 全端长列表折叠分页 × 智学网最新扫描 × 连接器修复',
    summary: '上传菁优网或自编原版 .docx 试卷后，小派可直接原位无损排版（100% 保留数学公式与几何插图，0.2 秒去掉解答题答案、插入答题留白或一键拆成学生卷+教师解析卷）；全 App 对话历史、教学产物、材料库、任务与学生等 11 处长列表统一支持分页折叠；智学网支持跨月抓最新扫描与全学期任意月份；中国生态连接器与 Skills/MCP 弹窗全面修复。',
    highlights: [
      {
        icon: 'doc.badge.gearshape.fill',
        title: '原版 Word 原位无损排版（保留公式与插图）',
        desc: '发来原版 .docx 要求调题间距、去解答题答案、加答题留白或拆学生卷/教师卷时，云端 OOXML 引擎直接原位精排并秒回可下载 Word 卡片。',
      },
      {
        icon: 'list.bullet.indent',
        title: '全 App 11 处长列表统一折叠分页与搜索',
        desc: 'AI 聊天历史、教学产物、任务清单、材料库、长期记忆、课堂实录、提醒与班级名册默认按页展示，支持关键词快搜、展开更多与一键收起。',
      },
      {
        icon: 'chart.bar.doc.horizontal.fill',
        title: '智学网支持「最新扫描」与全学期任意月份',
        desc: '不再局限于最近两个月，9/10 月出好的作业即使近期才做才扫描也能立即抓到，同时支持本学期全部与任意历史月份切换。',
      },
      {
        icon: 'link.circle.fill',
        title: '修复中国生态连接器及 3 处 iOS 弹窗点不开问题',
        desc: '飞书、钉钉、企微、flomo、语雀、高德等连接器卡片及技能/任务产物/作业登记子视图全部改为单层顺滑切换，一点即开。',
      },
    ],
  },
  {
    build_number: 53,
    version: '1.0.0',
    date: '2026-12-02',
    title: '聊天气泡附件卡片化升级：告别万字文档刷屏，轻点可按需预览原文',
    summary: '发送 Word/PDF/PPT/Excel 试卷或课件后，用户气泡不再把上万字解析正文整段摊开刷屏，而是自动收纳为轻巧的文件卡片（显示格式徽章、文件名与已解析字数），下方只保留你输入的那句话，同时完整保留小派多轮改题记忆；历史已发消息同步生效。',
    highlights: [
      {
        icon: 'doc.text.fill',
        title: '紧凑文件卡片取代整篇文档刷屏',
        desc: '自动识别并折叠「附件内容」提取正文，气泡顶部呈现清晰的 WORD/PDF/PPT/EXCEL/图片 卡片与解析字数，对话清爽直观。',
      },
      {
        icon: 'chevron.down.circle.fill',
        title: '默认折叠、点按展开小窗核对原文',
        desc: '需要确认文件提取内容时，轻点文件卡片即可在紧凑滚动框内预览正文，再次点击收起，不打断浏览节奏。',
      },
      {
        icon: 'sparkles',
        title: '多轮追问上下文完整无损 + 历史消息自动美化',
        desc: '小派依然掌握完整试卷正文方便持续改题、调间距与出变式，且此前已发送的带附件历史记录打开即自动折叠为卡片。',
      },
    ],
  },
  {
    build_number: 52,
    version: '1.0.0',
    date: '2026-12-02',
    title: '根治聊天菁优网链接点不动 × 独立全屏题库浏览器 × 试卷直达大卡片',
    summary: '彻底修复在对话页点击菁优网/21 世纪教育链接无响应的两处底层原因（iOS 原生弹窗层级冲突与 Fabric 文本点击被吞），同时在含试卷链接的回复下方自动展示醒目的原生直达按钮卡片，一点即开、登录记态、下载回流一气呵成。',
    highlights: [
      {
        icon: 'safari.fill',
        title: '内置浏览器升级为独立原生全屏路由，聊天页一点即弹',
        desc: '告别底层 Modal 在聊天窗口后被 iOS 静默丢弃的问题，点击任何菁优网或 21 世纪教育链接都会顺滑叠层弹出全屏浏览器，下载带回对话后原样返回当前聊天不丢进度。',
      },
      {
        icon: 'doc.text.fill',
        title: '聊天内联链接修复 + 自动生成「在内置浏览器打开下载」直达卡片',
        desc: '修复含链接文本在 iOS Fabric 下点不动的问题，并在回复下方自动呈现带试卷标题的大触区直达卡片，单手轻点直开官方页面下载 Word/PDF 试卷。',
      },
      {
        icon: 'lock.shield.fill',
        title: '自动升级 HTTPS + 补齐菁优/21 世纪下载 ATS 白名单',
        desc: '菁优网返回的 http:// 试卷链接自动升级为 https:// 打开，同时补齐 jyeoo.com 与 21cnjy.com 原生下载安全域例外，避免跳转链路被系统拦截。',
      },
    ],
  },
  {
    build_number: 51,
    version: '1.0.0',
    date: '2026-12-02',
    title: 'App 内置持久态题库浏览器：一次登录记住状态，试卷下载一键回流 EduPi',
    summary: '点击对话中菁优网（PaperUrl）或 21 世纪教育资源链接时，直接在本机内置持久化浏览器打开：登录一次后本机长期记住登录态，老师亲自点网页官方下载按钮后，App 原生携带 Cookie 接管下载文件，并弹出快捷坞一键「带回对话给小派」改题出变式、「存材料库」归档或「打印/分享」。',
    highlights: [
      {
        icon: 'safari.fill',
        title: '一次登录本机记态，直达菁优 PaperUrl 与 21 世纪资源页',
        desc: '对话中的菁优网与 21 世纪教育链接（含纯网址与 Markdown 链接）自动在 App 内置持久化 WKWebView 打开，登录态与 Cookie 仅保存在本机安全容器内，后续打开免重复登录，还内置「存登录码」辅助微信扫码登录。',
      },
      {
        icon: 'arrow.down.doc.fill',
        title: '原生 Cookie 感知下载接管 + 中文文件名自动还原',
        desc: '老师点击网页下载按钮时，iOS 原生模块携带当前 WKWebView 全部登录 Cookie（含跨子域跳转与 blob/data 客户端导出）将 Word/PDF/PPT 试卷下载到本地缓存，自动还原 RFC 5987 与 GBK 中文文件名。',
      },
      {
        icon: 'bubbles.and.sparkles.fill',
        title: '下载完成三键快捷坞：回对话 / 存材料库 / 打印分享',
        desc: '下载完毕立即弹出操作坞，可一键把试卷带回当前对话并自动深度提取全文让小派继续改题、出变式或配答案，也可一键归档到材料库或调起系统隔空打印与微信分享。',
      },
    ],
  },
  {
    build_number: 50,
    version: '1.0.0',
    date: '2026-12-02',
    title: '21 世纪教育本机直连桥接全面打通 × 菁优网智能组卷长超时加固',
    summary: '彻底解决海外云端调用 21 世纪教育题库触发地域限制（403 region_block）的问题：云端对话调用 21 世纪教育工具时，自动安全桥接至您手机（前台）或电脑端 EduPi 的中国大陆网络本机直连执行并秒级回传；同步将菁优网智能组卷（create_paper）超时放宽至 110 秒，根治 35 秒误中断。',
    highlights: [
      {
        icon: 'books.vertical.fill',
        title: '21 世纪教育 MCP 走手机/电脑本机国内网络静默执行',
        desc: '在对话中搜课件、查教案、看预览与获取下载直链时，iPhone 前台或电脑端 EduPi 会自动通过本机国内网络直连 21 世纪教育官方 MCP 并回传结果，不再被海外云端地域拦截。',
      },
      {
        icon: 'doc.text.magnifyingglass',
        title: '菁优网智能组卷超时放宽至 110 秒，彻底消除误中断',
        desc: '针对菁优网 AI 组卷（create_paper）耗时较长的特点，将等待超时从 35 秒提升至 110 秒，并优化超时可读中文提示，告别「提示信号中断」。',
      },
      {
        icon: 'lock.shield.fill',
        title: '桥接队列零明文凭证落盘 + 严格域名白名单保护',
        desc: '桥接队列表绝不存储任何 API Key 或 OAuth Token，仅在认证设备领单时经 TLS 内存态下发，并严格校验官方题库域名白名单，支持 401 令牌过期自动在本机国内网络无感续期。',
      },
    ],
  },
  {
    build_number: 49,
    version: '1.0.0',
    date: '2026-12-02',
    title: '全 App 代理控制权限打通：语音与文字直控配色、开关、界面与播控',
    summary: '文字聊天、全双工实时语音与按住说话对讲机全面获得整个 EduPi 的细粒度感知与控制权限：新增 7 套深浅自适应系统强调色，可一句话切换外观与所有本地/云端开关、定制小派 3D 形象与语音引擎、精准打开或关闭任意页面与功能抽屉、操控课堂录音与播控，全部支持一键撤销与防重放。',
    highlights: [
      {
        icon: 'paintpalette.fill',
        title: '深浅模式 + 7 套系统主题强调色，随时语音或文字换肤',
        desc: '新增默认暖陶、海洋蓝、森林绿、琥珀金、梅子紫、玫瑰红等 7 套深浅自适应系统配色，可随时让小派切换或通过个人设置手动点选，立即全局生效并支持一键撤销。',
      },
      {
        icon: 'switch.2',
        title: '全量本地与云端细粒度开关直控，双通道 100% 互通',
        desc: '无论是安静时段、主动协同四领域、思考过程显隐、小派 3D 配饰与音色，还是云端思考深度、运行空间、工具档位、技能/校本评价标准双开关、提醒与模型配置切换，文字与全双工语音均可精准查询与修改。',
      },
      {
        icon: 'rectangle.stack.fill',
        title: '细粒度到每个界面的打开与关闭，支持多级动作队列与安全护栏',
        desc: '一句指令即可直达 12 个页面、打开或关闭 19 个功能抽屉与任意弹窗，还能启动/停止课堂录课、切分析页签、调倍速与打开导出面板；删除与清空类高危操作均内置二次确认护栏，绝不泄露任何密钥。',
      },
      {
        icon: 'waveform.badge.mic',
        title: '全双工语音升级 33 项全能工具，说完再平滑切界面不打断播报',
        desc: '全双工语音与按住说话对讲机同步获得完整 App 控制与实时状态感知；涉及跳页或开抽屉时先等小派说完确认语再优雅切入目标界面，杜绝 iOS 双层弹窗遮挡。',
      },
    ],
  },
  {
    build_number: 48,
    version: '1.0.0',
    date: '2026-12-02',
    title: '双工语音全量权限打通、多级评价量表二级细项打分与全课圆球进度条升级',
    summary: '彻底修复双工语音查不到课表的问题并补齐 29 项全量教学与班主任查询权限；首页升级「一键上传」支持拍照与 Word/Excel/CSV/PDF/PPT 多格式文件；原生解析多层级学校观察量表并逐条展示二级细项得分与表现等级；重绘 EduPi 原创暖纸风课堂图表；上线全课圆球可拖动进度条与多维度自定义导出面板。',
    highlights: [
      {
        icon: 'waveform.circle.fill',
        title: '双工语音 29 项全量权限打通，精准秒查课表与教务',
        desc: '修复课表查询截断问题，补齐周课表、材料库、课堂实录、校本标准、记忆、智学网学情与班主任考勤/作业/成绩/值日等全量语音工具，张嘴即查。',
      },
      {
        icon: 'list.bullet.indent',
        title: '多级学校评价量表解析 + 逐条二级细项得分展开',
        desc: '支持导入 Word、Excel（含合并单元格）、CSV、PDF、TXT 或拍照导入任意多层级观察量表，课堂实录自动逐项给出二级指标得分、对应表现等级与课堂原话依据，点开维度即可查看全部细节分。',
      },
      {
        icon: 'arrow.up.doc.fill',
        title: '首页「一键上传」支持拍照与全格式文件 + 标准选择器放开',
        desc: '首页「一键上传」现支持立即拍照、相册选图与选取 Word/Excel/CSV/PDF/PPT 等多格式文件；修复 iOS 导入评价标准时非 PDF 文件置灰问题。',
      },
      {
        icon: 'slider.horizontal.3',
        title: 'EduPi 原创暖纸风课堂图表 + 全局圆球拖动进度条 + 自定义导出',
        desc: '课堂分析全面重绘为原创暖纸编辑风可视化；修复跳播第 12 分钟进度条停在最左侧的问题，新增可精细拖动的圆球手柄与实时时间气泡；导出支持自由勾选各分析模块、细项得分表与 4 种逐字稿模式。',
      },
    ],
  },
  {
    build_number: 47,
    version: '1.0.0',
    date: '2026-12-02',
    title: '课堂实录原生后台直传、纸质评价表拍照 OCR 与全维图表深度加固',
    summary: '历经三轮对抗性红队审计与公网全链路实测：课堂音频改用 iOS 原生磁盘流式后台直传与数据库原子合并，锁屏不中断且零丢片；校本课堂评价标准新增「拍照 / 相册 OCR 导入纸质评价表」与旧课「免重转写 15 秒按本校标准重评」；全面修正雷达图、S-T、Rt-Ch、学习金字塔几何与暖纸主题对比度。',
    highlights: [
      {
        icon: 'camera.viewfinder',
        title: '纸质评价表拍照一键 OCR 转校本 Skill（同步修好 PDF 提炼）',
        desc: '支持直接拍学校纸质听评课量表或微信截图，单跳视觉识别直出结构化评价维度；Word 合并单元格表格、文字 PDF 与纯图片扫描件提示全部打通。',
      },
      {
        icon: 'wand.and.stars',
        title: '旧课免重转写一键按本校标准秒评 + 专属独立评分通道',
        desc: '新导入或调整学校标准后，历史已转写课程点一下即可在约 15 秒内按新标准重评（无需重新转写）；云端改用 4 路并行分析与独立标准评分通道，保证 100% 维度覆盖与精准加权得分。',
      },
      {
        icon: 'icloud.and.arrow.up.fill',
        title: 'iOS 原生后台流式直传 + 原子防并发合并',
        desc: '改用 iOS 原生后台文件上传（零内存拷贝、锁屏不断流），支持长达 180 分钟课程（90 段），离线补传与并发确认零丢片、零串课。',
      },
      {
        icon: 'chart.bar.xaxis',
        title: '课堂图表几何精准校准与 A4 PDF 分页优化',
        desc: '修正弗兰德斯雷达标签偏移、S-T 1:1 比例尺、Rt-Ch 三角边界、学习金字塔 100% 严格求和与暖纸浅色对比度，导出多页 PDF 表格不再留白断行。',
      },
    ],
  },
  {
    build_number: 46,
    version: '1.0.0',
    date: '2026-12-01',
    title: '全维度课堂智能分析、校本评价标准 Skill 闭环与录音直传升级',
    summary: '彻底修好了已转写完成仍反复提示上传云端的问题，升级为二进制直传与顺序自动重试；课堂分析全面补齐 PTA 教学过程、学习金字塔 7 层留存率、提问散点、IRE、理答 5 分类、弗兰德斯 5 维互动与 S-T/Rt-Ch 象限；全新打通校本/集团评价标准一键沉淀为专属 Skill，同时服务审教案、写教案与课堂实录自动按标准打分。',
    highlights: [
      {
        icon: 'sparkles',
        title: '校本课堂评价标准一键转 Skill，全场景自动套用',
        desc: '在对话里把学校或集团的评价量表发给小派，或直接在课堂实录导入 Word/Excel/CSV/PDF/文本，小派会自动识别并询问转为专属 Skill——审教学设计、生成教案与课堂实录分析全部自动按本校标准执行。',
      },
      {
        icon: 'chart.bar.xaxis',
        title: '全维度课堂分析与 A4 PDF 报告',
        desc: '100% 基于真实课堂音频与逐字稿，新增细粒度行为泳道、PTA 教学过程模型、学习金字塔 7 层与平均知识留存率、新课标核心素养、流程重构、提问散点、IRE、教师理答 5 分类、弗兰德斯 5 维互动及 S-T/Rt-Ch 教学模式象限。',
      },
      {
        icon: 'icloud.and.arrow.up.fill',
        title: '修复已转写仍提示上传的问题，改用直传更稳更快',
        desc: '分段原声改走云端签名直传与逐段自动重试，解决长课多段上传中途断连；同步状态准确按剩余段数显示，全部同步后彻底不再打扰。',
      },
    ],
  },
  {
    build_number: 45,
    version: '1.0.0',
    date: '2026-12-01',
    title: '课堂实录全面重做：高密度列表、倍速回听、云端后台转写与思维图谱报告',
    summary: '彻底修好了已更新到最新版还反复弹更新提示的问题；同时把课堂实录大改版为支持上百节课的紧凑分组列表与底部录音栏，点开单节录音支持 0.75x–2.0x 倍速回听、云端真正后台高精度转写（成败均发系统通知）、自动 AI 总结与润色、交互式思维图谱、多维课堂图表与一键 PDF 分享。',
    highlights: [
      {
        icon: 'checkmark.seal.fill',
        title: '彻底修好最新版反复弹更新提示',
        desc: '自动读取 iOS 真实安装版本号，更新后只展示一次更新日志；点击「稍后」也会永久记住，绝不再每次打开都打扰。',
      },
      {
        icon: 'list.bullet.rectangle',
        title: '课堂实录高密度列表 + 底部一键录课',
        desc: '去掉臃肿大卡片，改为支持搜索、筛选与按日期分组的清爽紧凑列表，哪怕录满上百节课也能一眼找到。',
      },
      {
        icon: 'icloud.and.arrow.up.fill',
        title: '云端后台高精度转写，锁屏退出不中断',
        desc: '使用 OpenAI gpt-4o-mini-transcribe 在云端常驻后台异步转写，上传切片后可随时锁屏切微信，无论成功或失败都会第一时间推送提醒。',
      },
      {
        icon: 'point.3.connected.trianglepath.dotted',
        title: '倍速回听 + 自动润色总结 + 思维图谱与报告分享',
        desc: '单节录音内置 0.75x–2.0x 倍速与分段跳播，自动产出 AI 润色逐字稿、交互式思维图谱、时间分配与布鲁姆提问分析，一键导出精美 PDF 发微信。',
      },
    ],
  },
  {
    build_number: 44,
    version: '1.0.0',
    date: '2026-12-01',
    title: '课堂实录云端永久保存与本机录音找回',
    summary: '修复长录音 .m4a 云端原生转写与超时问题，新增云端录音持久化存储与全量本机录音扫描找回。',
    highlights: [
      {
        icon: 'icloud.fill',
        title: '课堂录音永久保存至云端',
        desc: '下课先将分段原声安全同步到云端，即使解析异常也永不丢录音。',
      },
      {
        icon: 'waveform',
        title: '修复 .m4a 原生转写与找回本机录音',
        desc: '全量扫描本机切片目录，兼容覆盖升级后的沙盒路径变化。',
      },
    ],
  },
  {
    build_number: 41,
    version: '1.0.0',
    date: '2026-11-30',
    title: '智学网月报 PDF 与每生知识图谱、课堂实录 AI 适配老师、切页秒开零转圈与五大板块减负',
    summary: '彻底修好了智学网抓数与全班每生薄弱知识图谱一键出 PDF/ZIP 包；把课堂实录改为「免填一键开录、AI 随录课次数渐进适配老师」；同时干掉了切 Tab 顶部转圈、把「积累」与独立「设置」彻底拆清爽，并给五大板块都做出了一目了然的首屏焦点。',
    highlights: [
      {
        icon: 'doc.richtext',
        title: '智学网真抓数 + 一键生成月度学情 PDF 与每生知识图谱包',
        desc: '自动识别执教班级并兼容「703 班 / 七年级 3 班 / 3」等写法，同时支持一键生成高清中文 A4《月度班级学情总报 PDF》和覆盖全班每名学生的《薄弱知识图谱诊断手册》ZIP 包。',
      },
      {
        icon: 'waveform.path.ecg',
        title: '课堂实录重构：AI 去适配老师，而不是老师适配 AI',
        desc: '去掉了进门就逼老师改的 5 个固定环节和 3 条清单：现在点一下「开始录这节课」就能直接讲；课后只呈现有真实依据的观察，并随着录课次数增加慢慢浮现适合你的关注点供一键保留或忽略。',
      },
      {
        icon: 'bolt.fill',
        title: '彻底告别切 Tab 顶部一直转圈',
        desc: '解绑了后台静默刷新对顶部下拉转圈的抢占，修好了磁盘缓存命中，切换首页、班务、任务、班级、积累零等待秒开。',
      },
      {
        icon: 'rectangle.grid.2x2',
        title: '五大板块首屏焦点清晰，「积累」与「设置」彻底分家',
        desc: '每一页顶部都给出此刻最要紧的一件事与直接动作按钮；「积累」回归纯粹的四大教学资产库，全部密钥、连接器、主动交付规则、隐私与内测管理收纳进右上角独立的「设置」页。',
      },
    ],
  },
  {
    build_number: 40,
    version: '1.0.0',
    date: '2026-11-30',
    title: '3 拍动态粒子开屏、全站界面去 AI 味精修与 iOS 质感弹簧动效升级',
    summary: '彻底告别打开 App 时的静态黑方框，换上 84 颗粒子螺旋汇聚成 π 的动态开屏并丝滑衔接首页或登录页；同时按高克制编辑级美学重塑了全站色板、暗色模式、字体排版与 10 个核心业务页，清除了所有工程黑话，并为全站按钮、弹窗、卡片和标签页换上统一 120Hz 级弹簧动效。',
    highlights: [
      {
        icon: 'sparkles',
        title: '全新 3 拍动态粒子开屏 + 登录页无缝衔接',
        desc: '打开 App 不再出现死板的居中静图：粒子从温润纸面/深炭底色螺旋汇聚成 π，随后视登录状态径向溶解推入首页，或平滑上浮衔接登录页，全程尊重系统减弱动态效果设置。',
      },
      {
        icon: 'paintpalette',
        title: '全站去 AI 味与术语大清扫',
        desc: '深色模式升级为护眼温润炭灰，统一 4px 视觉网格与克制高光层级；全面清除了课堂实录、今日建议、工作台与对话页里的工程黑话与多余星标，只保留老师看得懂的清晰信息。',
      },
      {
        icon: 'hand.tap',
        title: '统一 Apple 质感弹簧动效与手势物理',
        desc: '为卡片按压、分段滑块、底部导航栏、列表左滑橡皮筋阻力、卡片堆叠滑动与弹窗提示统一接入物理弹簧反馈，同时修好了后台动画空转与弹窗拖拽闪回问题。',
      },
      {
        icon: 'rectangle.stack',
        title: '核心业务 8 页大幅减负',
        desc: '首页导航精简为 4 个清晰入口；对话回复去掉笨重外框改为清爽阅读排版并折叠低频按钮；学生详情页 9 个零散按钮收拢为通讯录式 3 主操作 + 更多抽屉；周课表网格换上柔和纸面配色。',
      },
    ],
  },
  {
    build_number: 39,
    version: '1.0.0',
    date: '2026-11-30',
    title: '全站子页前后端对齐、呼吸灯一键全部已读与 TestFlight 邀请码自助激活',
    summary: '彻底修好了抽屉弹窗提示被遮挡、Core 审核页点采纳/拒绝无反应等 10 处前后端字段错配；给 AI 悬浮球和提醒收件箱加上了「单条已读 / 全部已读」立刻熄灭呼吸灯；同时上线 Apple TestFlight 邀请码体系，新老师安装后用邀请码自建账号即可进入。',
    highlights: [
      {
        icon: 'checkmark.shield',
        title: '全站子页点击即刻有反馈，Core 审核真落盘',
        desc: '修复了 iOS 弹窗遮挡 Toast 提示和 Core 审核队列 10 处数据库字段错配；现在点击「采纳 / 修订确认 / 拒绝」会立刻生效、移除条目并同步刷新相关数据。',
      },
      {
        icon: 'bell.badge',
        title: 'AI 呼吸灯支持「单条已读 / 全部已读」一键熄灯',
        desc: '点击悬浮小派弹窗或提醒收件箱，可逐条点「已读」或一键「全部已读（熄灭呼吸灯）」；任务完成横幅也新增「知道了」按钮，不再一直闪灯。',
      },
      {
        icon: 'ticket',
        title: 'TestFlight 邀请码自助激活（免填邮箱、自设账密）',
        desc: '新老师通过 Apple TestFlight 安装后，在登录页切换「邀请码激活」输入邀请码并自设账号名/邮箱与密码即可自动进入个人空间。',
      },
      {
        icon: 'person.badge.key',
        title: '管理员专属发码台：生成邀请码并追踪邀请了谁',
        desc: '管理员可一键生成并复制微信邀请文案、停用/启用邀请码，并随时查看每个邀请码具体邀请了谁；受邀成员无权二次发码，且默认自带模型 Key。',
      },
    ],
  },
  {
    build_number: 38,
    version: '1.0.0',
    date: '2026-11-30',
    title: '主动交付分类授权、版式先沟通记忆与小派全面说人话',
    summary: '在首页设置与「积累」工作台新增分级主动交付权限中心：你可以按品类允许小派提前直接做好学案、教案、小练或 PPT 成品，开工前先聊好版式记成长期记忆；同时全面重构了小派说话方式，先给结论、默认 3–5 行极简人话不刷屏。',
    highlights: [
      {
        icon: 'sparkles.rectangle.stack',
        title: '分类授权：学案/教案/小练/PPT 允许直接做好',
        desc: '按教学备课、学情反思、行政总结、家校沟通 4 类 8 项独立选择「直接做好 / 先问我 / 仅提醒」及成品格式（Word .docx / PPT .pptx / 纯文本）；家校消息严守只写草稿绝不外发。',
      },
      {
        icon: 'slider.horizontal.3',
        title: '先沟通版式再开工，记住就不重复问',
        desc: '支持 30 秒快捷勾选 PPT 配色、学案栏目与小练题量，或直接「和小派聊一下」发样板定规矩，自动存入长期记忆，以后主动交付和日常对话都严格照做。',
      },
      {
        icon: 'text.bubble',
        title: '小派全面说人话：先给结论、极简不刷屏',
        desc: '清除了官话开场、系统黑话和动辄 800 字大长文；默认 3–5 行说清重点，长成品直接装进 Word/PPT 文件卡片，设置里还可按需切「极简 / 适中 / 详细」。',
      },
      {
        icon: 'doc.richtext',
        title: '后台真成品自动直出 + 翡翠绿呼吸灯提醒',
        desc: '小派在后台按课表与你的版式记忆做好 Word/PPT 后自动入材料库并点亮悬浮小派翡翠绿呼吸灯，一点即可预览、发微信或「微调版式并记住」。',
      },
    ],
  },
  {
    build_number: 37,
    version: '1.0.0',
    date: '2026-11-30',
    title: '课堂声学实录副驾、一拍即办相机、弱网离线队列与动态呼吸灯小派',
    summary: '把 AI 悬浮形象换成了活灵活现的立体动态小派（任务完成亮绿呼吸灯、有事提醒亮橙双拍灯），新增 0 Token 端侧声学课堂实录+下课自动证据复盘、一拍即办教学相机与全站弱网离线补传。',
    highlights: [
      {
        icon: 'waveform.path.ecg',
        title: '课堂声学实录 + 自由环节节奏 + 下课自动证据复盘',
        desc: '纯本机 0 Token 实时分析课堂参与度、候答静默与连续单讲时长，支持自由定环节时间、端侧免费中文字幕、静音拍板书和极省 Token 把脉提醒；下课自动生成 Obsidian 同款证据级复盘。',
      },
      {
        icon: 'camera.viewfinder',
        title: '首页「一拍即办」四大教学现场捕手',
        desc: '随手拍黑板板书自动存材料库绑课节、拍错题作业关联学生出变式卷、拍通知监考表直接进校历、拍纸质花名册成绩单自动表格化。',
      },
      {
        icon: 'icloud.and.arrow.up',
        title: '弱网/离线本地写队列（电梯教室不丢记录）',
        desc: '断网也能照常建任务、记观察、存记忆、拍板书、按住口述语音或保存整节课堂录音，走出教学楼恢复信号自动幂等补传。',
      },
      {
        icon: 'sparkles',
        title: '全新活态动态小派 + 完成/提醒呼吸灯',
        desc: '悬浮小派升级为通话同款 3D 动态形象并同步您的外观定制：任务完成亮翡翠绿呼吸灯直达产物，有提醒时亮琥珀橙双拍呼吸灯一键查看。',
      },
    ],
  },
  {
    build_number: 36,
    version: '1.0.0',
    date: '2026-11-29',
    title: '对话一键调 47 技能、首页全局秒搜、二维周课表与学生 3 秒速览',
    summary: '把老师每天点得最勤的 4 个高频页面彻底顺手了一遍：长对话打字不卡、首页顶部秒搜全局、课表一眼看全周、点进学生 3 秒看清多源学情。',
    highlights: [
      {
        icon: 'sparkles',
        title: '对话页一键召唤 47 项教学技能 + 长对话零卡顿',
        desc: '输入框上方新增「技能」快捷入口，47 项教学技能与 4 大能力包随时搜、一键发；历史消息独立缓存并新增「存记忆」按钮，长对话输入更跟手。',
      },
      {
        icon: 'magnifyingglass',
        title: '首页右上角全局秒搜（Spotlight）',
        desc: '点开放大镜即可瞬时搜索学生、任务、47 项技能、历史对话、周课表、教学材料和工作区记忆，一点直达。',
      },
      {
        icon: 'calendar',
        title: '周课表全新二维彩色网格视图',
        desc: '课表默认展示周一至周五（自动扩展周末）二维彩色课格，高亮今天与当前正在上的课；点课节直接备课，点空白格直接补课。',
      },
      {
        icon: 'person.text.rectangle',
        title: '学生详情 3 秒多源速览 + 时间轴筛选',
        desc: '头部一栏同时看到观察记录、班务行为分与智学网最新得分状态，支持一键进「防错发家长」核对与按分类筛选时间轴。',
      },
    ],
  },
  {
    build_number: 35,
    version: '1.0.0',
    date: '2026-11-29',
    title: '非强制新手引导、动态来电小派与登录页「π」粒子',
    summary: '给新加入的老师准备了 30 秒说人话新手教程与首页小清单，来电画面换回活灵活现的小派形象，登录页粒子也变成了立体 π。',
    highlights: [
      {
        icon: 'book.pages',
        title: '30 秒新手引导 + 首页上手清单（不强制）',
        desc: '新账号首次登录轻提示去哪填 API Key、附 10 秒申请攻略与常用试玩话术，随时可跳过；首页小清单自动打勾，随时可隐藏，老用户不被打扰。',
      },
      {
        icon: 'waveform.circle.fill',
        title: '紧急来电恢复动态小派形象',
        desc: '小派主动呼入振铃时展示你的动态立体小派形象，点击小派或接听键即可无缝进入实时语音对话。',
      },
      {
        icon: 'sparkles',
        title: '登录页升级立体「π」粒子云',
        desc: '登录页粒子球升级为呼吸聚散的「π」字形粒子云，指尖划过还能拨散再聚拢。',
      },
    ],
  },
  {
    build_number: 34,
    version: '1.0.0',
    date: '2026-11-28',
    title: '班级引擎、47 项教学技能与密钥安全全面升级',
    summary: '把电脑端最核心的班级算法和教学技能库完整装进手机，同时加上密钥加密保护与大白话更新提醒。',
    highlights: [
      {
        icon: 'chart.bar.xaxis',
        title: '成绩增值分析 + 智能排座/排班',
        desc: '手机上直接跑 Core 同源的成绩增值评价、性别均衡排座和值日轮班，支持保存、历史版本回滚和一键发布任务。',
      },
      {
        icon: 'sparkles',
        title: '47 项教学技能 + 4 大官方能力包',
        desc: '覆盖家长会、期末评语、课后复盘草稿、安全教育总结等日常场景，在对话和技能库里随时一键调用。',
      },
      {
        icon: 'checkmark.shield',
        title: '家长防错发确认 & 溯源回忆',
        desc: '问学生历史自带原始观察证据，遇到同名同学会先让你确认；起草家长消息前先核对收件人，绝不自动乱发。',
      },
      {
        icon: 'lock.shield',
        title: 'API 密钥加密保护 & 档案可回滚',
        desc: '对话、实时语音、生图可分别填自己的 Key，服务端 AES-256 加密存储；学生档案支持看修改历史和一键恢复。',
      },
    ],
  },
  {
    build_number: 33,
    version: '1.0.0',
    date: '2026-11-28',
    title: '智学网一键扫码直连 & 班级四视图升级',
    summary: '彻底修好智学网手机扫码登录，并把「班级」页升级成座位、成绩、值日、图谱一站式视图。',
    highlights: [
      {
        icon: 'qrcode.viewfinder',
        title: '智学网扫码秒连',
        desc: '保存二维码到相册、智学网扫一扫确认后切回自动绑定教师账号，不再提示校验失败。',
      },
      {
        icon: 'square.grid.2x2',
        title: '新版座位表 / 双源成绩 / 值日周历',
        desc: '座位表支持讲台视角翻转、全班缩略和导出 A4 打印 PDF；值日点名可一键给到岗同学加分。',
      },
    ],
  },
  {
    build_number: 32,
    version: '1.0.0',
    date: '2026-11-27',
    title: '「正在上课」呼吸灯 & 界面视觉减负',
    summary: '去掉生硬的绕圈线条，换上更安静克制的卡片层级与原生态呼吸灯提示。',
    highlights: [
      {
        icon: 'dot.radiowaves.left.and.right',
        title: '「正在上课」柔和呼吸灯',
        desc: '上课期间顶部显示柔和呼吸灯与剩余分钟，提醒直观不刺眼。',
      },
      {
        icon: 'rectangle.stack',
        title: '首页与班务页更清爽',
        desc: '精简重复按钮，把低频工具收到抽屉里，首屏更聚焦当下要办的事。',
      },
    ],
  },
  {
    build_number: 31,
    version: '1.0.0',
    date: '2026-11-27',
    title: '紧急来电不卡顿 & 「积累」页大改版',
    summary: '修好紧急语音来电接听卡顿，接通提速一倍，并把「积累」页重排成清晰的工作中枢。',
    highlights: [
      {
        icon: 'phone.fill.arrow.up.right',
        title: '小派紧急来电丝滑接听',
        desc: '重要事项可像微信语音一样打到手机上，接听后直接开口汇报并接着语音商量处理。',
      },
      {
        icon: 'square.stack.3d.up',
        title: '「积累」页一目了然',
        desc: '材料库、教育记忆、待确认、待提醒四项核心数字置顶，高频功能排成 2×2 大磁贴。',
      },
    ],
  },
] as const;

export async function getLastSeenReleaseBuild(): Promise<number> {
  try {
    const raw = await SecureStore.getItemAsync(LAST_SEEN_BUILD_KEY);
    const parsed = Number.parseInt(String(raw || '0'), 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export async function markReleaseBuildSeen(buildNumber = CURRENT_APP_BUILD): Promise<void> {
  try {
    await SecureStore.setItemAsync(LAST_SEEN_BUILD_KEY, String(buildNumber));
  } catch {
    // ignore storage errors
  }
}

export async function getDismissedServerReleaseBuild(): Promise<number> {
  try {
    const raw = await SecureStore.getItemAsync(DISMISSED_SERVER_BUILD_KEY);
    const parsed = Number.parseInt(String(raw || '0'), 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export async function markServerReleaseBuildDismissed(buildNumber: number): Promise<void> {
  try {
    await SecureStore.setItemAsync(DISMISSED_SERVER_BUILD_KEY, String(buildNumber));
  } catch {
    // ignore storage errors
  }
}
