import React, { useState } from 'react';
import { Text, View } from 'react-native';

import {
  readClassroomObject,
  type ClassroomDomain,
  type ClassroomObjectDetail,
} from '@/api';
import { useClassroomObjectsQuery } from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Card,
  EmptyState,
  GroupedList,
  Pill,
  Row,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  useToast,
} from '@/ui';

interface SpaceClassroomSheetProps {
  visible: boolean;
  onClose: () => void;
}

const DOMAIN_LABEL: Record<ClassroomDomain, string> = {
  grades: '成绩方案',
  seating: '座位表',
  duty: '值日安排',
};

export function SpaceClassroomSheet({ visible, onClose }: SpaceClassroomSheetProps) {
  const { colors, spacing, typography } = useTheme();
  const { workspaceId } = useSession();
  const { showToast } = useToast();

  const [domain, setDomain] = useState<ClassroomDomain>('grades');
  const [detail, setDetail] = useState<ClassroomObjectDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const listQuery = useClassroomObjectsQuery(domain, visible);
  const records = listQuery.data ?? [];

  const openDetail = async (id: string) => {
    if (!workspaceId) return;
    setLoadingDetail(true);
    try {
      const rec = await readClassroomObject(workspaceId, domain, id);
      setDetail(rec);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '读取方案详情失败', 'error');
    } finally {
      setLoadingDetail(false);
    }
  };

  return (
    <Sheet
      visible={visible}
      title={detail ? String(detail.input?.title || DOMAIN_LABEL[domain]) : '班级方案'}
      onClose={() => {
        if (detail) {
          setDetail(null);
        } else {
          onClose();
        }
      }}>
      {detail ? (
        <View style={{ gap: spacing.md }}>
          <Card>
            <View style={{ gap: spacing.xs }}>
              <Pill label={DOMAIN_LABEL[detail.domain]} tone="neutral" />
              <Text style={[typography.title2, { color: colors.text, marginTop: 4 }]}>
                {String(detail.input?.title || detail.id)}
              </Text>
              <Text style={[typography.footnote, { color: colors.textMuted }]}>
                {detail.input?.class_name ? `${String(detail.input.class_name)} · ` : ''}
                版本 v{detail.revision}
              </Text>
            </View>
          </Card>

          <Card variant="soft">
            <Text style={[typography.caption1, { color: colors.textDim, marginBottom: 6 }]}>
              方案摘要
            </Text>
            <Text style={[typography.footnote, { color: colors.text }]}>
              {JSON.stringify(detail.result, null, 2).slice(0, 1200)}
            </Text>
          </Card>
        </View>
      ) : (
        <View style={{ gap: spacing.lg }}>
          <SegmentedControl<ClassroomDomain>
            value={domain}
            onChange={setDomain}
            options={[
              { value: 'grades', label: '成绩' },
              { value: 'seating', label: '座位' },
              { value: 'duty', label: '值日' },
            ]}
          />

          {listQuery.isLoading || loadingDetail ? (
            <View style={{ gap: spacing.sm }}>
              <SkeletonCard lines={2} />
              <SkeletonCard lines={2} />
            </View>
          ) : records.length > 0 ? (
            <GroupedList variant="flat">
              {records.map((item) => (
                <Row
                  key={item.id}
                  title={item.title}
                  subtitle={[item.class_name, `v${item.revision}`].filter(Boolean).join(' · ')}
                  icon={
                    domain === 'grades'
                      ? 'chart.bar.xaxis'
                      : domain === 'seating'
                        ? 'square.grid.3x3'
                        : 'list.bullet.clipboard'
                  }
                  chevron
                  onPress={() => void openDetail(item.id)}
                />
              ))}
            </GroupedList>
          ) : (
            <EmptyState
              icon="square.grid.2x2"
              title={`暂无${DOMAIN_LABEL[domain]}`}
              message="在桌面端生成或保存方案后，这里会实时同步查看。"
            />
          )}
        </View>
      )}
    </Sheet>
  );
}
