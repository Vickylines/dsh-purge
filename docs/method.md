# 实现与复测

## 文件如何配对

相对路径用 `/` 分隔，统一为 Unicode NFC，保留大小写。先匹配同一路径，再按长度和 SHA-256 对剩余文件分组。只有组内恰好一对时才归入路径变化。其余同内容记录分别保留，引用同一组候选路径。文件清单按路径排序，核对结果依次列出改变、路径变化、缺少、新增和一致。

每个复核标记绑定两侧的相对路径、长度和摘要。交换清单时交换标记的方向，恢复进度时依据文件版本重新定位。搜索支持任一侧路径和摘要片段，每页最多显示 50 条记录。

## 读取和过滤

浏览器持有文件引用，后台线程先筛选路径，再按需请求最多 2 MiB 的切片。页面移交缓冲区，后台线程累计摘要。取消时结束该次任务，页面保留上一次完整结果。命令行使用 Node.js 文件流，跳过符号链接和特殊文件，读完后复查长度和修改时间。

过滤规则见 [src/files.mjs](../src/files.mjs)，名称匹配忽略大小写。被略过的子目录按一项计数。

| 类别 | 匹配范围 |
| --- | --- |
| 缓存与依赖 | `.git`、`.svn`、`.hg`、`node_modules`、`__pycache__`、`.venv`、`.DS_Store`、`Thumbs.db`、`.cache`、`__MACOSX`、`.idea` 和以 `._` 开头的名称 |
| 本机配置 | `.aws`、`.ssh`、`.gnupg`、`.npmrc`、`.pypirc`、`.netrc`、`credentials.json`、`local.properties`、`.env` 和以 `.env.` 开头的名称 |
| 密钥及证书 | `id_rsa`、`id_dsa`、`id_ed25519`、`id_ecdsa`，以及扩展名为 `pem`、`p12`、`pfx`、`jks`、`keystore`、`key`、`kdbx`、`mobileprovision` 的项目 |

浏览器以文件选择器返回的内容为准。为便于复核，建议将准备发送的资料单独放入一个文件夹，文件写入结束后再生成清单。

## 可复现检查

```sh
npm ci
npm run check
node tools/scale.mjs
```

单元与集成测试覆盖比较、进度、命令行、分块读取和单页构建。规模测试固定生成两份各 10,000 条的清单。每侧有 3,000 份相同图注，核对结果共 13,000 行，其中 9,000 处差异。图注候选共用两组数组。

[本次测量](scale.json)使用 Windows 和 Node.js 24.18.1。每项预热 3 次，记录 11 次。内存中的清单比较中位数 4.15 毫秒，按路径搜索 0.58 毫秒，从解析后的进度对象恢复 24.19 毫秒。文件读取和页面绘制单独进行。

浏览器测试需要 Playwright 对应的浏览器。已安装的 Chromium 可通过 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指定。

```sh
npx playwright-core install chromium firefox webkit
npm run browser -- chromium
npm run browser -- firefox
npm run browser -- webkit
```

检查键盘操作、下载与回读、进度恢复、目录与散文件、取消、分页和 320 至 1366 像素的六档宽度。可给命令追加随附页和原始目录，逐条比对桌面与浏览器生成的清单。

```sh
npm run browser -- chromium dist/receipt.html ./delivery
```
