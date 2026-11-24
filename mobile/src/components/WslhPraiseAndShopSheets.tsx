import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import React, { useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { wslhApi } from '@/api/wslh';
import {
  useWslhCreatePraiseMutation,
  useWslhPraiseListQuery,
  useWslhPraiseStatsQuery,
  useWslhSaveShopProductMutation,
  useWslhShopOrdersQuery,
  useWslhShopOverviewQuery,
  useWslhShopProductsQuery,
  useWslhStudentsQuery,
  useWslhUpdateShopOrderMutation,
} from '@/api/wslh/queries';
import type { WslhPraiseCategory, WslhScanStudent } from '@/api/wslh/types';
import {
  enqueueOfflineHomeroomAction,
  isLikelyNetworkError,
} from '@/state/offlineQueue';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  GroupedList,
  Pill,
  RollingNumber,
  Row,
  SearchField,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  TactilePushButton,
  TransferGlowOverlay,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { getTodayIso } from '@/utils/date';

// === Native Module #5: Growth Praise & Awards (成长表扬) ===

const PRAISE_CATEGORIES: readonly { key: WslhPraiseCategory; label: string }[] = [
  { key: 'learning_progress', label: '学习进步' },
  { key: 'responsibility', label: '责任担当' },
  { key: 'peer_help', label: '互助友爱' },
  { key: 'labor', label: '热爱劳动' },
  { key: 'sports', label: '体育拼搏' },
  { key: 'arts', label: '艺术特长' },
  { key: 'class_contribution', label: '班级贡献' },
];

function praiseCategoryLabel(key: string): string {
  return PRAISE_CATEGORIES.find((c) => c.key === key)?.label || key || '成长表扬';
}

export function WslhPraiseSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { activeClassId, activeClassName } = useWslhSession();

  const [tab, setTab] = useState<'create' | 'list' | 'board'>('create');
  const [category, setCategory] = useState<WslhPraiseCategory>('learning_progress');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [fact, setFact] = useState('');
  const [search, setSearch] = useState('');

  const studentsQuery = useWslhStudentsQuery(visible);
  const listQuery = useWslhPraiseListQuery(visible && tab === 'list');
  const statsQuery = useWslhPraiseStatsQuery(visible && tab === 'board');
  const createMutation = useWslhCreatePraiseMutation();

  const students = useMemo(
    () => (Array.isArray(studentsQuery.data) ? studentsQuery.data : []),
    [studentsQuery.data],
  );
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => !q || s.name.toLowerCase().includes(q));
  }, [search, students]);

  const handleSubmit = async () => {
    if (selectedIds.length === 0 || !fact.trim()) {
      triggerErrorHaptic();
      showToast('请选择学生并填写表扬事迹', 'warning');
      return;
    }
    try {
      await createMutation.mutateAsync({
        studentIds: selectedIds,
        category,
        fact: fact.trim(),
        occurredAt: getTodayIso(),
        includeInGrowthReport: true,
      });
      setSelectedIds([]);
      setFact('');
      triggerSuccessHaptic();
      showToast('成长表扬已写入并同步至学期档案', 'success');
      setTab('list');
    } catch (err) {
      if (isLikelyNetworkError(err) && activeClassId) {
        const tok = `prs-off-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        await enqueueOfflineHomeroomAction({
          id: tok,
          kind: 'praise_create',
          label: `成长表扬 · ${selectedIds.length} 人`,
          createdAt: Date.now(),
          payload: {
            classId: activeClassId,
            studentIds: selectedIds,
            category,
            fact: fact.trim(),
            occurredAt: getTodayIso(),
            requestToken: tok,
          },
        });
        setSelectedIds([]);
        setFact('');
        triggerSuccessHaptic();
        showToast('当前弱网，成长表扬已存入离线待传队列，联网后自动补传', 'info');
        return;
      }
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '表扬记录保存失败', 'error');
    }
  };

  return (
    <Sheet
      visible={visible}
      title={`成长表扬${activeClassName ? ` · ${activeClassName}` : ''}`}
      onClose={onClose}>
      <View style={{ gap: spacing.md }}>
        <SegmentedControl<'create' | 'list' | 'board'>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'create', label: '发一条表扬' },
            { value: 'list', label: '近期表扬' },
            { value: 'board', label: '表扬榜' },
          ]}
        />

        {tab === 'create' ? (
          <View style={{ gap: spacing.md }}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}>
              {PRAISE_CATEGORIES.map((c) => {
                const active = category === c.key;
                return (
                  <Pressable
                    key={c.key}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerSelectionHaptic();
                      setCategory(c.key);
                    }}
                    style={[
                      styles.chip,
                      {
                        borderRadius: radii.sm,
                        backgroundColor: active ? colors.text : colors.surfaceSoft,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption1,
                        { color: active ? colors.canvas : colors.textMuted, fontWeight: '600' },
                      ]}>
                      {c.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <TextInput
              value={fact}
              onChangeText={setFact}
              multiline
              textAlignVertical="top"
              placeholder="记录具体闪光点（自动同步至学期成长档案）…"
              placeholderTextColor={colors.textDim}
              style={[
                typography.body,
                styles.textArea,
                {
                  color: colors.text,
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                },
              ]}
            />

            <SectionHeader
              title={`选择受表扬学生（已选 ${selectedIds.length} 人）`}
              actionLabel={selectedIds.length > 0 ? '清空' : undefined}
              onAction={() => setSelectedIds([])}
            />
            <SearchField value={search} onChangeText={setSearch} placeholder="搜索学生姓名" />
            <View style={styles.pillGrid}>
              {filtered.map((st) => {
                const sid = st._id || st.id || '';
                const picked = selectedIds.includes(sid);
                return (
                  <Pressable
                    key={sid}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerSelectionHaptic();
                      setSelectedIds((prev) =>
                        prev.includes(sid) ? prev.filter((x) => x !== sid) : [...prev, sid],
                      );
                    }}
                    style={[
                      styles.studentPill,
                      {
                        borderRadius: radii.sm,
                        backgroundColor: picked ? colors.accent : colors.surfaceSoft,
                        borderColor: picked ? colors.accent : colors.border,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.footnote,
                        { color: picked ? '#FFFFFF' : colors.text, fontWeight: picked ? '600' : '400' },
                      ]}>
                      {st.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <TactilePushButton
              title={createMutation.isPending ? '正在写入…' : `发送成长表扬（${selectedIds.length} 人）`}
              icon="rosette"
              loading={createMutation.isPending}
              disabled={selectedIds.length === 0 || !fact.trim()}
              onPress={() => void handleSubmit()}
            />
          </View>
        ) : tab === 'list' ? (
          listQuery.isLoading ? (
            <SkeletonCard lines={3} />
          ) : (listQuery.data ?? []).length > 0 ? (
            <GroupedList variant="flat">
              {(listQuery.data ?? []).map((p) => {
                const names =
                  p.studentSnapshots?.map((s) => s.name).join('、') ||
                  p.studentNames?.join('、') ||
                  '学生';
                return (
                  <Row
                    key={p.recordId || p._id}
                    title={`${names} · ${praiseCategoryLabel(p.category)}`}
                    subtitle={[p.occurredAt?.slice(0, 10), p.fact].filter(Boolean).join(' · ')}
                    trailing={<Pill label="已入档" tone="neutral" />}
                  />
                );
              })}
            </GroupedList>
          ) : (
            <EmptyState icon="rosette" title="暂无成长表扬记录" />
          )
        ) : statsQuery.isLoading ? (
          <SkeletonCard lines={3} />
        ) : (statsQuery.data?.topStudents ?? []).length > 0 ? (
          <GroupedList variant="flat">
            {(statsQuery.data?.topStudents ?? []).map((s, idx) => (
              <Row
                key={s.studentId || `${s.studentName}-${idx}`}
                title={`${idx + 1}. ${s.studentName}`}
                trailing={<Pill label={`${s.count} 次表扬`} tone={idx < 3 ? 'accent' : 'neutral'} />}
              />
            ))}
          </GroupedList>
        ) : (
          <EmptyState icon="rosette" title="暂无表扬排行" />
        )}
      </View>
    </Sheet>
  );
}

// === Native Module #6: Points Shop + Quick Student Code Adjust (积分商城 & 码记分) ===

export function WslhShopAndScanSheet({
  visible,
  onClose,
  initialTab = 'orders',
}: {
  visible: boolean;
  onClose: () => void;
  initialTab?: 'orders' | 'products' | 'scan';
}) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { activeClassId, activeClassName } = useWslhSession();

  const [tab, setTab] = useState<'orders' | 'products' | 'scan'>(initialTab);
  const [newProdName, setNewProdName] = useState('');
  const [newProdPoints, setNewProdPoints] = useState('10');
  const [newProdStock, setNewProdStock] = useState('10');

  // Quick code scan / adjust state + real camera QR burst scanner
  const [codeInput, setCodeInput] = useState('');
  const [resolvedStudent, setResolvedStudent] = useState<WslhScanStudent | null>(null);
  const [resolving, setResolving] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [scanGlow, setScanGlow] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [burstPoints, setBurstPoints] = useState<number>(1);
  const [burstFeed, setBurstFeed] = useState<
    { id: string; name: string; points: number; time: string }[]
  >([]);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const lastScannedRef = useRef<Map<string, number>>(new Map());
  const scanBusyRef = useRef(false);

  const extractStudentCodeFromBarcode = (raw: string): string => {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    try {
      if (trimmed.includes('://') || trimmed.includes('code=')) {
        const parsed = new URL(trimmed.includes('://') ? trimmed : `https://local/?${trimmed}`);
        const fromParam =
          parsed.searchParams.get('code') ||
          parsed.searchParams.get('studentCode') ||
          parsed.searchParams.get('sc');
        if (fromParam) return fromParam.trim();
      }
    } catch {
      // treat as raw code
    }
    return trimmed;
  };

  const handleToggleCameraScan = async () => {
    if (cameraActive) {
      setCameraActive(false);
      return;
    }
    if (!cameraPermission?.granted) {
      const next = await requestCameraPermission();
      if (!next.granted) {
        triggerErrorHaptic();
        showToast('请在系统设置中允许 EduPi 使用相机扫码', 'warning');
        return;
      }
    }
    triggerLightHaptic();
    setCameraActive(true);
  };

  const handleBarcodeScanned = async (result: BarcodeScanningResult) => {
    if (!cameraActive || !activeClassId || scanBusyRef.current) return;
    const code = extractStudentCodeFromBarcode(result.data || '');
    if (!code) return;
    const now = Date.now();
    const lastAt = lastScannedRef.current.get(code) ?? 0;
    if (now - lastAt < 2200) return;

    lastScannedRef.current.set(code, now);
    scanBusyRef.current = true;
    try {
      const stu = await wslhApi.scan.studentResolve(activeClassId, code);
      await wslhApi.scan.adjust({
        classId: activeClassId,
        studentCode: code,
        points: burstPoints,
      });
      const updatedPoints = (stu.points ?? 0) + burstPoints;
      setCodeInput(code);
      setResolvedStudent({ ...stu, studentCode: code, points: updatedPoints });
      setScanGlow(true);
      setTimeout(() => setScanGlow(false), 750);
      const hhmm = new Date().toTimeString().slice(0, 5);
      setBurstFeed((prev) =>
        [
          { id: `${code}-${now}`, name: stu.name, points: burstPoints, time: hhmm },
          ...prev,
        ].slice(0, 8),
      );
      triggerSuccessHaptic();
      showToast(
        `连扫入账：${stu.name} ${burstPoints > 0 ? `+${burstPoints}` : burstPoints} 分`,
        'success',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '未识别该学生积分码', 'warning');
    } finally {
      scanBusyRef.current = false;
    }
  };

  const overviewQuery = useWslhShopOverviewQuery(visible);
  const ordersQuery = useWslhShopOrdersQuery(undefined, visible && tab === 'orders');
  const productsQuery = useWslhShopProductsQuery(visible && tab === 'products');
  const studentsQuery = useWslhStudentsQuery(visible && tab === 'scan');
  const updateOrderMutation = useWslhUpdateShopOrderMutation();
  const saveProductMutation = useWslhSaveShopProductMutation();

  const overview = overviewQuery.data;

  const handleOrderAction = (orderId: string, name: string, op: 'deliver' | 'cancel') => {
    Alert.alert(
      op === 'deliver' ? '核销发放奖品' : '退单并返还积分',
      op === 'deliver' ? `确认已向学生发放「${name}」？` : `确认取消「${name}」并退回学生积分？`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: op === 'deliver' ? '确认核销' : '确认退单',
          style: op === 'cancel' ? 'destructive' : 'default',
          onPress: () => {
            void (async () => {
              try {
                await updateOrderMutation.mutateAsync({ orderId, operation: op });
                triggerSuccessHaptic();
                showToast(op === 'deliver' ? '已核销发放' : '已退单并返分', 'success');
              } catch (err) {
                triggerErrorHaptic();
                showToast(err instanceof Error ? err.message : '订单操作失败', 'error');
              }
            })();
          },
        },
      ],
    );
  };

  const handleCreateProduct = async () => {
    const pts = Number.parseInt(newProdPoints, 10);
    const stock = Number.parseInt(newProdStock, 10);
    if (!newProdName.trim() || !Number.isInteger(pts) || pts < 1 || !Number.isInteger(stock) || stock < 0) {
      triggerErrorHaptic();
      showToast('请填写有效奖品名、积分与库存', 'warning');
      return;
    }
    try {
      await saveProductMutation.mutateAsync({
        name: newProdName.trim(),
        points: pts,
        stock,
        active: true,
      });
      setNewProdName('');
      triggerSuccessHaptic();
      showToast('新奖品已上架至积分商城', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存奖品失败', 'error');
    }
  };

  const handleResolveCode = async (rawCode?: string) => {
    const code = (rawCode ?? codeInput).trim();
    if (!code || !activeClassId || resolving) return;
    setResolving(true);
    try {
      const stu = await wslhApi.scan.studentResolve(activeClassId, code);
      setResolvedStudent({ ...stu, studentCode: code });
      triggerSuccessHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '未识别到对应学生积分码', 'error');
    } finally {
      setResolving(false);
    }
  };

  const handleSelectStudentForQuickCode = async (studentId: string) => {
    if (!activeClassId || resolving) return;
    setResolving(true);
    try {
      const res = await wslhApi.scan.studentCode(activeClassId, studentId);
      setCodeInput(res.code);
      const stu = await wslhApi.scan.studentResolve(activeClassId, res.code);
      setResolvedStudent({ ...stu, studentCode: res.code });
      triggerSelectionHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '读取学生积分码失败', 'error');
    } finally {
      setResolving(false);
    }
  };

  const handleQuickAdjust = async (points: number) => {
    if (!activeClassId || !resolvedStudent?.studentCode || adjusting) return;
    setAdjusting(true);
    try {
      await wslhApi.scan.adjust({
        classId: activeClassId,
        studentCode: resolvedStudent.studentCode,
        points,
      });
      setResolvedStudent((prev) =>
        prev ? { ...prev, points: (prev.points ?? 0) + points } : prev,
      );
      setScanGlow(true);
      setTimeout(() => setScanGlow(false), 750);
      triggerSuccessHaptic();
      showToast(
        `${resolvedStudent.name} ${points > 0 ? `+${points}` : points} 分已实时入账`,
        'success',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '记分失败', 'error');
    } finally {
      setAdjusting(false);
    }
  };

  return (
    <Sheet
      visible={visible}
      title={`积分商城与码记分${activeClassName ? ` · ${activeClassName}` : ''}`}
      onClose={onClose}>
      <View style={{ gap: spacing.md }}>
        <View
          style={[
            styles.metricRow,
            { backgroundColor: colors.surfaceSoft, borderRadius: radii.md },
          ]}>
          <View style={styles.metricCell}>
            <RollingNumber
              value={overview?.pendingOrders ?? 0}
              lineHeight={24}
              style={{
                ...typography.title3,
                color: (overview?.pendingOrders ?? 0) > 0 ? colors.accent : colors.text,
                fontWeight: '700',
              }}
            />
            <Text style={[typography.caption1, { color: colors.textMuted }]}>待核销</Text>
          </View>
          <View style={[styles.divider, { backgroundColor: colors.separator }]} />
          <View style={styles.metricCell}>
            <RollingNumber
              value={overview?.deliveredOrders ?? 0}
              lineHeight={24}
              style={{ ...typography.title3, color: colors.text, fontWeight: '700' }}
            />
            <Text style={[typography.caption1, { color: colors.textMuted }]}>已发放</Text>
          </View>
          <View style={[styles.divider, { backgroundColor: colors.separator }]} />
          <View style={styles.metricCell}>
            <RollingNumber
              value={overview?.activeProducts ?? 0}
              lineHeight={24}
              style={{ ...typography.title3, color: colors.text, fontWeight: '700' }}
            />
            <Text style={[typography.caption1, { color: colors.textMuted }]}>在架奖品</Text>
          </View>
        </View>

        <SegmentedControl<'orders' | 'products' | 'scan'>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'orders', label: '兑换订单', badge: overview?.pendingOrders || undefined },
            { value: 'products', label: '奖品库存' },
            { value: 'scan', label: '积分码速记' },
          ]}
        />

        {tab === 'orders' ? (
          ordersQuery.isLoading ? (
            <SkeletonCard lines={3} />
          ) : (ordersQuery.data ?? []).length > 0 ? (
            <View style={{ gap: spacing.sm }}>
              {(ordersQuery.data ?? []).map((ord) => {
                const oid = ord.orderId || ord._id || ord.id || '';
                const isPending = ord.status === 'pending';
                return (
                  <Card key={oid}>
                    <View style={{ gap: 8 }}>
                      <View style={styles.rowBetween}>
                        <Text style={[typography.headline, { color: colors.text, flex: 1 }]}>
                          {ord.studentName || '学生'} · {ord.productName || '奖品'}
                        </Text>
                        <Pill
                          label={
                            isPending ? '待核销' : ord.status === 'delivered' ? '已发放' : '已取消'
                          }
                          tone={isPending ? 'accent' : 'neutral'}
                        />
                      </View>
                      <Text style={[typography.caption1, { color: colors.textMuted }]}>
                        消耗 {ord.points} 积分
                      </Text>
                      {isPending ? (
                        <View style={styles.inlineBtns}>
                          <Button
                            title="核销发放"
                            size="sm"
                            loading={updateOrderMutation.isPending}
                            onPress={() =>
                              handleOrderAction(oid, ord.productName || '奖品', 'deliver')
                            }
                          />
                          <Button
                            title="退单返分"
                            size="sm"
                            variant="secondary"
                            onPress={() =>
                              handleOrderAction(oid, ord.productName || '奖品', 'cancel')
                            }
                          />
                        </View>
                      ) : null}
                    </View>
                  </Card>
                );
              })}
            </View>
          ) : (
            <EmptyState icon="bag" title="暂无积分兑换订单" />
          )
        ) : tab === 'products' ? (
          <View style={{ gap: spacing.md }}>
            <Card>
              <View style={{ gap: spacing.sm }}>
                <SectionHeader title="上架新奖品" />
                <TextInput
                  value={newProdName}
                  onChangeText={setNewProdName}
                  placeholder="奖品名称（如：免作业券 / 文具盲盒）"
                  placeholderTextColor={colors.textDim}
                  style={[
                    typography.body,
                    styles.input,
                    {
                      color: colors.text,
                      backgroundColor: colors.surfaceSoft,
                      borderColor: colors.border,
                      borderRadius: radii.sm,
                    },
                  ]}
                />
                <View style={styles.inlineBtns}>
                  <TextInput
                    value={newProdPoints}
                    onChangeText={setNewProdPoints}
                    keyboardType="number-pad"
                    placeholder="所需积分"
                    placeholderTextColor={colors.textDim}
                    style={[
                      typography.footnote,
                      styles.input,
                      {
                        flex: 1,
                        color: colors.text,
                        backgroundColor: colors.surfaceSoft,
                        borderColor: colors.border,
                        borderRadius: radii.sm,
                      },
                    ]}
                  />
                  <TextInput
                    value={newProdStock}
                    onChangeText={setNewProdStock}
                    keyboardType="number-pad"
                    placeholder="库存数"
                    placeholderTextColor={colors.textDim}
                    style={[
                      typography.footnote,
                      styles.input,
                      {
                        flex: 1,
                        color: colors.text,
                        backgroundColor: colors.surfaceSoft,
                        borderColor: colors.border,
                        borderRadius: radii.sm,
                      },
                    ]}
                  />
                  <Button
                    title="上架"
                    size="sm"
                    loading={saveProductMutation.isPending}
                    onPress={() => void handleCreateProduct()}
                  />
                </View>
              </View>
            </Card>

            {productsQuery.isLoading ? (
              <SkeletonCard lines={3} />
            ) : (productsQuery.data ?? []).length > 0 ? (
              <GroupedList variant="flat">
                {(productsQuery.data ?? []).map((prod) => (
                  <Row
                    key={prod.productId || prod._id || prod.id}
                    title={prod.name}
                    subtitle={`库存 ${prod.stock} · 已兑 ${prod.deliveredCount ?? 0}`}
                    trailing={<Pill label={`${prod.points} 分`} tone="accent" />}
                  />
                ))}
              </GroupedList>
            ) : (
              <EmptyState icon="gift" title="暂无上架奖品" />
            )}
          </View>
        ) : (
          <View style={{ gap: spacing.md }}>
            {/* Real Camera QR Continuous Burst Scoring */}
            <Card variant="soft">
              <View style={{ gap: spacing.sm }}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[typography.headline, { color: colors.text }]}>
                      相机连扫加分
                    </Text>
                    <Text style={[typography.caption1, { color: colors.textMuted }]}>
                      锁定分值后连续对准学生积分码，自动防重复入账
                    </Text>
                  </View>
                  <Button
                    title={cameraActive ? '关闭相机' : '开启连扫'}
                    icon={cameraActive ? 'xmark' : 'qrcode.viewfinder'}
                    size="sm"
                    variant={cameraActive ? 'secondary' : 'primary'}
                    onPress={() => void handleToggleCameraScan()}
                  />
                </View>

                <View style={styles.inlineBtns}>
                  <Text style={[typography.caption1, { color: colors.textDim }]}>连扫分值</Text>
                  {([1, 2, 3, -1] as const).map((pts) => {
                    const active = burstPoints === pts;
                    return (
                      <Pressable
                        key={pts}
                        accessibilityRole="button"
                        onPress={() => {
                          triggerSelectionHaptic();
                          setBurstPoints(pts);
                        }}
                        style={[
                          styles.burstChip,
                          {
                            borderRadius: radii.sm,
                            backgroundColor: active ? colors.accent : colors.surface,
                            borderColor: active ? colors.accent : colors.border,
                          },
                        ]}>
                        <Text
                          style={[
                            typography.caption1,
                            {
                              color: active ? colors.accentContrast : colors.text,
                              fontWeight: '700',
                            },
                          ]}>
                          {pts > 0 ? `+${pts}` : pts}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {cameraActive && visible && tab === 'scan' ? (
                  <View
                    style={[
                      styles.cameraWrap,
                      { borderColor: colors.accent, borderRadius: radii.md },
                    ]}>
                    <CameraView
                      style={styles.cameraView}
                      facing="back"
                      barcodeScannerSettings={{
                        barcodeTypes: ['qr', 'code128', 'code39'],
                      }}
                      onBarcodeScanned={(res) => void handleBarcodeScanned(res)}
                    />
                    <TransferGlowOverlay active={scanGlow} />
                    <View pointerEvents="none" style={styles.cameraOverlay}>
                      <View style={[styles.scanReticle, { borderColor: colors.accent }]} />
                      <Text style={styles.cameraHint}>
                        对准学生积分码自动 {burstPoints > 0 ? `+${burstPoints}` : burstPoints} 分
                      </Text>
                    </View>
                  </View>
                ) : null}

                {burstFeed.length > 0 ? (
                  <View style={{ gap: 4 }}>
                    <Text style={[typography.caption1, { color: colors.textDim }]}>
                      本轮连扫记录（{burstFeed.length}）
                    </Text>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.chipRow}>
                      {burstFeed.map((item) => (
                        <Pill
                          key={item.id}
                          label={`${item.name} ${item.points > 0 ? `+${item.points}` : item.points}`}
                          tone={item.points > 0 ? 'accent' : 'neutral'}
                        />
                      ))}
                    </ScrollView>
                  </View>
                ) : null}
              </View>
            </Card>

            <View style={styles.inlineBtns}>
              <TextInput
                value={codeInput}
                onChangeText={setCodeInput}
                placeholder="输入或粘贴学生积分码"
                placeholderTextColor={colors.textDim}
                autoCapitalize="characters"
                style={[
                  typography.body,
                  styles.input,
                  {
                    flex: 1,
                    color: colors.text,
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}
              />
              <Button
                title={resolving ? '查询…' : '识别'}
                loading={resolving}
                onPress={() => void handleResolveCode()}
              />
            </View>

            {resolvedStudent ? (
              <Card variant="tinted" style={{ position: 'relative', overflow: 'hidden' }}>
                <TransferGlowOverlay active={scanGlow} />
                <View style={{ gap: spacing.sm }}>
                  <View style={styles.rowBetween}>
                    <Text style={[typography.title3, { color: colors.text }]}>
                      {resolvedStudent.name}
                    </Text>
                    <Pill label={`当前 ${resolvedStudent.points ?? 0} 分`} tone="accent" />
                  </View>
                  <View style={styles.inlineBtns}>
                    {([1, 2, 5, -1, -2] as const).map((pts) => (
                      <Pressable
                        key={pts}
                        accessibilityRole="button"
                        disabled={adjusting}
                        onPress={() => void handleQuickAdjust(pts)}
                        style={[
                          styles.ptsChip,
                          {
                            borderRadius: radii.sm,
                            backgroundColor: pts > 0 ? colors.accent : colors.surface,
                            borderColor: pts > 0 ? colors.accent : colors.borderStrong,
                          },
                        ]}>
                        <Text
                          style={[
                            typography.footnote,
                            {
                              color: pts > 0 ? colors.accentContrast : colors.text,
                              fontWeight: '700',
                            },
                          ]}>
                          {pts > 0 ? `+${pts}` : pts}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              </Card>
            ) : null}

            <SectionHeader title="或直接点选学生定位积分码" />
            <View style={styles.pillGrid}>
              {(studentsQuery.data ?? []).slice(0, 36).map((st) => {
                const sid = st._id || st.id || '';
                return (
                  <Pressable
                    key={sid}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerLightHaptic();
                      void handleSelectStudentForQuickCode(sid);
                    }}
                    style={[
                      styles.studentPill,
                      {
                        borderRadius: radii.sm,
                        backgroundColor: colors.surfaceSoft,
                        borderColor: colors.border,
                      },
                    ]}>
                    <Text style={[typography.footnote, { color: colors.text }]}>{st.name}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  chipRow: {
    gap: 6,
    paddingVertical: 2,
  },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  textArea: {
    minHeight: 92,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  input: {
    minHeight: 40,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pillGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  studentPill: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderWidth: StyleSheet.hairlineWidth,
  },
  metricRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingVertical: 10,
  },
  metricCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  divider: {
    width: StyleSheet.hairlineWidth,
    marginVertical: 4,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  inlineBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  ptsChip: {
    flex: 1,
    minWidth: 46,
    paddingVertical: 9,
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  burstChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  cameraWrap: {
    height: 224,
    overflow: 'hidden',
    position: 'relative',
    borderWidth: 1.5,
  },
  cameraView: {
    flex: 1,
  },
  cameraOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  scanReticle: {
    width: 144,
    height: 144,
    borderRadius: 16,
    borderWidth: 2,
    backgroundColor: 'rgba(0,0,0,0.08)',
  },
  cameraHint: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: 'hidden',
  },
});
