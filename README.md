# 服务器管理

面向 iPhone 的 SSH 客户端，最低目标系统为 iOS 16。界面采用纸白、墨绿黑与朱砂红。服务器连接由设备上的 libssh2 建立。终端使用随包加载的 xterm.js，AI 接口和 SSH 会话独立工作。

## 使用

1. 点首页右上角加号，填写名称、地址、端口和用户名，再选密码或私钥。保存的信息会出现在首页。
2. 点主机打开终端。首次连接请通过独立渠道核对 SHA-256 指纹，例如在服务器控制台运行 `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`，具体公钥文件以服务器实际使用的主机密钥为准。指纹变化会中止认证。
3. 返回首页可以切换前台会话。网络中断后，从终端右上角菜单重新连接，会打开新的 Shell。iOS 可能挂起后台进程。
4. 在设置内配置兼容 Chat Completions 的 HTTPS 基础地址、模型名、API Key。终端右上角对话按钮打开助手，支持粘贴日志、读取选区、取最近终端输出、检查磁盘或 Nginx。发送前可预览、编辑。
5. 密码、私钥、口令、模型密钥及主机指纹保存在仅本机可用的钥匙串中。主机信息和常用命令保存在应用偏好设置中。日志检查使用主机配置里的绝对路径，默认 `/var/log/nginx/error.log`。

## 构建

在 macOS 上安装 Xcode 和 CMake，运行 `bash Scripts/build-unsigned.sh`。脚本针对 arm64 iPhone 真机构建静态依赖，编译 Xcode 工程，核对 Mach-O 平台、架构、签名状态及包结构，然后生成 `Build/ServerManager-unsigned.ipa` 和 SHA-256 摘要。第一次构建需要网络下载依赖。要用 Xcode 调试，先运行 `bash Scripts/dependencies.sh`，再打开 `ServerManager.xcodeproj`，选择自己的 Team 和设备。

GitHub Actions 配置位于 `.github/workflows/ios.yml`。推送到 main、master 或 server-manager-ios 分支将运行传输层、界面测试和 macOS 构建。成功后从该次运行的 Artifacts 下载 ServerManager-unsigned，解开外层 ZIP 即可取得 IPA。

未签名 IPA 用于后续签名。普通 iPhone 真机安装需要与签名方式匹配的应用标识、证书及描述文件。

## 工程结构

- App/Runtime.swift 管理 Keychain、主机身份核验和会话队列。
- App/ServerManager.swift 负责 iOS 窗口、本地 WebKit 界面与原生功能桥接。
- Core/Transport.c 实现 SSH 握手、认证、PTY、窗口尺寸和固定只读检查。
- App/Web 包含本地界面、终端渲染和第三方许可。
- Tests 包含临时 OpenSSH 服务器集成测试和移动界面测试。界面测试使用测试用原生桥接响应。

开发时默认 Bundle ID 为 `app.shouji.servermanager`，实际签名可调整。
