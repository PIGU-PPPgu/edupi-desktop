# EduPi Mobile (iOS)

EduPi iOS 客户端，基于 Expo（React Native + TypeScript + `expo-router`）构建，面向 iOS 17+ / iOS 26+ Liquid Glass 原生交互。

## 架构

- **设计系统 (`src/theme/`, `src/ui/`)**：对齐桌面端 `app/native-theme.css` 与 `app/edupi-*.css` 明暗语义色板，使用 SF Pro Dynamic Type 层级、Reanimated 动效、iOS 原生大标题折叠与 `NativeTabs` 底栏。
- **数据与认证 (`src/api/`, `src/state/`)**：直连线上 Supabase（`https://edupi.intelliclass.online`），通过 `expo-secure-store` 分块持久化 Auth session，并按 `contracts/edupi-mobile-dashboard-v1.json` 校验云端契约身份。
- **信息架构 (4 Tabs)**：
  1. `今天`（课表、待办任务、校历安排、快速记录入口）
  2. `对话`（AI 协作，桌面/云端 Runtime 转发）
  3. `班级`（班级筛选、搜索、学生档案与观察时间线）
  4. `工作台`（桌面全模块聚合入口、材料与教育记忆）

## 本地配置与运行

1. 复制 `.env.example` 为 `.env.local`（已 gitignore），填入 `EXPO_PUBLIC_SUPABASE_URL` 与 `EXPO_PUBLIC_SUPABASE_ANON_KEY`。
2. 安装依赖并构建原生 iOS 工程：

```bash
npm install
npx expo prebuild -p ios --clean
npx expo run:ios
```

3. 静态检查：

```bash
npx tsc --noEmit
npx expo lint
```
