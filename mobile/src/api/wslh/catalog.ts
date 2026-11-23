import type {
  WslhAuthContext,
  WslhSecondaryFeature,
  WslhSecondaryFeatureGroup,
} from './types';

function feat(
  route: string,
  label: string,
  subtitle: string,
  icon: string,
  params?: Record<string, string>,
): WslhSecondaryFeature {
  return { id: route, route, label, subtitle, icon, params };
}

/**
 * Secondary / heavy-interaction Headteacher-helper modules served via authenticated WebView.
 * Top 6 high-frequency workflows (考勤、行为积分、随手留痕/录音、作业登记、统一学生档案、风险与通知)
 * are built natively in EduPi Editorial UI and intentionally omitted here.
 */
const HEAD_TEACHER_GROUPS: WslhSecondaryFeatureGroup[] = [
  {
    title: '班级与排班',
    items: [
      feat('Seating', '智能座位安排', '3D 排座方案与学生特征配置', 'rectangle.grid.3x2'),
      feat('DutyRoster', '值日轮值表', '分组值日排班、调班与检查记录', 'checklist'),
      feat('PEAttendance', '体育考勤', '体育课出勤与达标预警统计', 'figure.run'),
      feat('SubjectTeacherCollaboration', '学科教师协作', '多学科任课评价与班级协同', 'person.3'),
    ],
  },
  {
    title: '成绩与成长报告',
    items: [
      feat('GradeAnalysis', '成绩分析看板', '考试分布、进退步与学科对比', 'chart.bar.xaxis'),
      feat('GradeImport', '导入成绩表', 'Excel / CSV 成绩批量导入映射', 'square.and.arrow.down'),
      feat('Trends', '成长趋势图', '多期成绩与考勤变化趋势', 'chart.line.uptrend.xyaxis'),
      feat('GrowthReports', '学期成长档案', '一键生成并审阅全班成长报告', 'doc.richtext'),
      feat('PraiseRecords', '成长表扬与奖状', '批量生成成长表扬与荣誉证书', 'rosette'),
      feat('ClassDevelopmentReport', '班级发展报告', '阶段性班情总结报告导出', 'chart.pie'),
    ],
  },
  {
    title: '调解、扫描与工具',
    items: [
      feat('ClassCourt', '班级调解（班级法庭）', '多方陈述、录音证据与调解归档', 'scale.3d'),
      feat('SmartScan', '智能拍照扫描', '拍照识别名单、回执与手写材料', 'doc.viewfinder'),
      feat('Scan', '扫一扫加分码', '扫描学生码与积分卡快捷记分', 'qrcode.viewfinder'),
      feat('ImportCenter', '导入中心', '学生名单与班级资料批量导入', 'tray.and.arrow.down'),
      feat('Toolbox', '班主任工具箱', '更多实用班务辅助小工具', 'wrench.and.screwdriver'),
    ],
  },
];

export function getWslhSecondaryFeatureGroups(
  auth?: WslhAuthContext | null,
): WslhSecondaryFeatureGroup[] {
  if (!auth || auth.isRegistered === false) return [];
  const hasClass = Boolean(auth.classId && auth.permissions?.canReadClass);
  const subjectMembership = (auth.subjectMemberships || []).find(
    (m) => m.classId === auth.classId && m.status !== 'inactive',
  );
  const isSubjectMode =
    Boolean(subjectMembership) || auth.role === 'subject_teacher';

  const baseGroups: WslhSecondaryFeatureGroup[] = !hasClass
    ? []
    : isSubjectMode
      ? [
          {
            title: '学科教学协同',
            items: [
              feat(
                'SubjectTeacherCollaboration',
                '课堂评价与学科协作',
                '查看和提交本学科课堂表现',
                'person.3',
                subjectMembership ? { membershipId: subjectMembership.id, mode: 'mine' } : undefined,
              ),
              feat('GradeAnalysis', '学科成绩分析', '查看本班考试成绩分布', 'chart.bar.xaxis'),
            ],
          },
        ]
      : HEAD_TEACHER_GROUPS;

  const psychWorkspace = (auth.organizationWorkspaces || []).find(
    (w) => w.hasPsychologyWorkspace,
  );
  const hasOrg = (auth.organizations || []).length > 0;
  const schoolItems: WslhSecondaryFeature[] = [];
  if (psychWorkspace) {
    schoolItems.push(
      feat(
        'PsychologyWorkspace',
        '心理工作台',
        '学校心理关怀与学生档案协同',
        'heart.text.square',
        { organizationId: psychWorkspace.organizationId },
      ),
    );
  }
  if (hasOrg || auth.permissions?.canManageOrganizations) {
    schoolItems.push(
      feat('SchoolWorkspace', '学校组织与制度库', '校级多班治理、风险上报与制度检索', 'building.2'),
    );
  }

  return schoolItems.length > 0
    ? [...baseGroups, { title: '学校与心理协同', items: schoolItems }]
    : baseGroups;
}
