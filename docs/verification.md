# 文件核对实测

[1.2 版原文对照与复测](text.md)记录了新版的用时和对照方法。下列文件夹测试与内存测试使用 1.1 版。

## 收到一万份小文件

在 Windows 上准备三份各 10,000 条的清单。交付前有 3,000 份图注内容相同。两次收件的总大小都是 101,500 字节，补发时其中一份图注改名，改变了整组候选。

初次核对有 9,000 处差异，先全部标记为已核对。补发后仍有 9,000 处差异，其中新出现 501 处、再次变化 6,499 处、保持原样 2,000 处。另有 501 条旧记录移出差异清单。工具沿用 2,000 个标记。

两种读取方式各测六轮，每轮交换先后顺序。两份离线页面共用同一套补发界面，旧版从分支首个版本 `039b263` 取回三份读取模块。表中使用六轮中位数，文件夹和清单都从选择完成计到结果绘制后的第二个动画帧。每轮另行下载进度与两次收件 CSV，分别与预期对象及文本比较。

| 环境 | 原版目录 | 新版目录 | 新版打开清单 | 每轮最长帧间隔的中位数 |
| --- | ---: | ---: | ---: | ---: |
| [Chromium 153](measurements/chromium.json) | 7.28 秒 | 2.82 秒 | 36 毫秒 | 1,126 降到 32 毫秒 |
| [Firefox 155](measurements/firefox.json) | 3.12 秒 | 1.10 秒 | 63 毫秒 | 111 增至 121 毫秒 |
| [WebKit 26.6](measurements/webkit.json) | 39.11 秒 | 14.09 秒 | 94 毫秒 | 2,831 降到 60 毫秒 |

Firefox 另做了[选择器对照](measurements/picker-firefox.json)。只有目录选择器的空白页在六轮中也出现 150 至 248 毫秒的帧间隔。上表保留完整耗时。测量期间电脑还在执行其他浏览器测试，结果适合比较同机两种读法。

[命令行](measurements/node.json)使用 Node.js 24.18.1。计时包含遍历、读取、摘要计算和排序。串行版为 9.97 秒，六个读取任务共享队列后为 0.88 秒。十二份结果与独立生成的清单完全一致。

## 只在内存中配对

[内存测量](scale.json)预热 3 轮，记录 11 轮。比较两份清单用时中位数为 6.84 毫秒，补发核对为 16.36 毫秒，搜索两次收件记录为 1.73 毫秒，从解析后的双次收件进度对象恢复为 73.77 毫秒。

[穷举测试](../tests/round-exhaustive.test.mjs)设置三条路径，每条有空缺、内容 A 和内容 B 三种状态。两种内容长度相同。交付前、初次收件和补发各有 27 种目录，合计 19,683 种组合。测试逐一枚举所有可能配对，对比配对结果、变化分组与沿用标记。

## 复测

在仓库根目录执行。浏览器使用 Playwright 对应的版本。已安装的 Chromium 可通过 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指定。

```sh
npm ci
npm run check
python tools/archive.py --check
npx playwright-core install chromium firefox webkit
npm run browser -- chromium
npm run browser -- firefox
npm run browser -- webkit
```

文件夹基准首次运行时会创建一万份小文件。第二次起可直接复用，保留两个读取版本的生成目录。

```sh
node tools/scale.mjs
node tools/scale-folder.mjs
node tools/scale-baseline.mjs
node tools/scale-node.mjs
node tools/scale-picker.mjs
```

在下面的命令里分别使用 `chromium`、`firefox` 和 `webkit`。原始数据写到标准输出，控制台进度写到标准错误。

```sh
node tools/scale-browser.mjs chromium .preview/redelivery-test 6 .preview/reader-comparison/serial.html .preview/reader-comparison/streams.html
```

带随附清单的单页可以直接指定原始目录做核对。

```sh
npm run browser -- chromium dist/receipt.html ./delivery
```
