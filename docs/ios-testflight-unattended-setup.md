# iOS 无人值守 TestFlight 上传配置指南（Apple 官方 `.p8` API Key）

当 macOS 锁屏或终端在非交互后台执行 `xcodebuild -exportArchive` 时，系统登录钥匙串会拒绝访问 Xcode 账号凭据并报 `DVTSecErrorDomain Code=-25308`。

使用 Apple 官方的 **App Store Connect API Key（`.p8`）** 后，`xcodebuild` 会直接以官方 API 密钥认证上传，完全不依赖 macOS 登录钥匙串，支持锁屏与夜间自动化发布。

## 1. 在 App Store Connect 生成一次密钥（约 60 秒）

1. 打开 [App Store Connect](https://appstoreconnect.apple.com/) → **用户和访问** → **集成** → **App Store Connect API**。
2. 点击 **生成 API 密钥**（`+`）：
   - 名称：`EduPi Release Bot`
   - 访问权限：**App 管理（App Manager）** 或 **管理员（Admin）**
3. 下载生成的 `AuthKey_<KEYID>.p8`（仅能下载一次），并记下页面顶部的 **Issuer ID**（UUID）和该密钥的 **Key ID**。

## 2. 放置到本机用户目录（严禁提交到 Git 仓库）

```bash
mkdir -p ~/.appstoreconnect/private_keys ~/.config/edupi
chmod 700 ~/.appstoreconnect/private_keys ~/.config/edupi
mv ~/Downloads/AuthKey_<KEYID>.p8 ~/.appstoreconnect/private_keys/
chmod 600 ~/.appstoreconnect/private_keys/AuthKey_<KEYID>.p8

cat > ~/.config/edupi/asc-api.env <<'EOF'
ASC_KEY_ID=<您的KEYID>
ASC_ISSUER_ID=<您的ISSUER_UUID>
EOF
chmod 600 ~/.config/edupi/asc-api.env
```

## 3. 一键预检与一键发版

```bash
# 1) 验证密钥识别（不会打印任何密钥正文）
./scripts/ios-testflight-upload.sh --check-auth

# 2) 一键执行 Release 归档、三目标版本检查、严格签名校验、Hermes 产物验真、上传 TestFlight 并自动清理临时目录
./scripts/ios-testflight-upload.sh
```

> 仅验证原生编译与三目标产物而不上传时，可运行：`./scripts/ios-testflight-upload.sh --archive-only`。
