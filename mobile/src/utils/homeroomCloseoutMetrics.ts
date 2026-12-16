// M116: Pure helpers for Homeroom Daily 4-Item Clearance Ring (zero RN imports)

export type HomeroomClearanceKey = 'attendance' | 'duty' | 'risks' | 'shop';

export interface HomeroomClearanceItem {
  id: HomeroomClearanceKey;
  label: string;
  done: boolean;
  statusText: string;
}

export interface HomeroomDailyClearance {
  items: HomeroomClearanceItem[];
  doneCount: number;
  totalCount: number;
  ratio: number;
  allClear: boolean;
}

export function computeHomeroomDailyClearance(params: {
  canManageHomeroom: boolean;
  attendanceSubmitted: boolean;
  dutyStatusLabel: string;
  pendingRisksAndFollowups: number;
  pendingShopOrders: number;
}): HomeroomDailyClearance {
  const items: HomeroomClearanceItem[] = [];
  if (params.canManageHomeroom) {
    items.push({
      id: 'attendance',
      label: '考勤',
      done: params.attendanceSubmitted,
      statusText: params.attendanceSubmitted ? '已提交' : '待点名',
    });
    const dutyDone = params.dutyStatusLabel === '已验收';
    items.push({
      id: 'duty',
      label: '值日',
      done: dutyDone,
      statusText: dutyDone ? '已验收' : params.dutyStatusLabel || '待验收',
    });
  }

  const risksDone = params.pendingRisksAndFollowups <= 0;
  items.push({
    id: 'risks',
    label: '跟进',
    done: risksDone,
    statusText: risksDone ? '已清零' : `${params.pendingRisksAndFollowups} 项待办`,
  });

  const shopDone = params.pendingShopOrders <= 0;
  items.push({
    id: 'shop',
    label: '奖品',
    done: shopDone,
    statusText: shopDone ? '无积压' : `${params.pendingShopOrders} 待核销`,
  });

  const totalCount = items.length;
  const doneCount = items.filter((it) => it.done).length;
  const ratio = totalCount > 0 ? doneCount / totalCount : 1;

  return {
    items,
    doneCount,
    totalCount,
    ratio,
    allClear: totalCount > 0 && doneCount === totalCount,
  };
}
