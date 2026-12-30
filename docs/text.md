# 两次补发改了什么

[下载核对台](Handoff.zip?raw=true)，解压后打开 `handoff.html`，选「试一试滨海手册样例」。

打开「资料/样点表.csv」，点「对照原文」。南湾的记录数从 15 改为 16，底色标在最后一位。北湾这一行作为上下文保留。

![南湾记录数从 15 改为 16](sample-table.png)

按 Esc 回到清单，选择「试用补发」。点「再次变化」里的路线，比较三份文件。

| 版本 | 内容 | 大小 |
| --- | --- | ---: |
| 原件 | 在灯塔集合。 | 19 字节 |
| 上次 | 在灯塔集合，沿小路走到北湾。 | 43 字节 |
| 本次 | 在码头集合，沿小路走到北湾。 | 43 字节 |

先看「上次与本次」，再看「原件与本次」。前者能看到集合地点变了，后者还会标出新增的路线。

## 自己的文件

选两个文件夹，展开同一路径的内容变化。两份原件来自本次选择时，页面直接列出差异。用清单或保存的进度打开时，按提示选回原件。核对台会先比较字节数和 SHA-256。每次重新打开对照窗口都会再读一次原件。

一份文件可有多处变化。输入序号后按回车可以跳转。勾选「只看正文改动」，跳过文件开头的 UTF-8 签名变化和纯换行变化。勾选「显示空白」可辨认空格与制表符。

每份原文的上限是 2 MiB、32,768 行，每行至多 4,096 个 UTF-16 代码单元。窗口只接收当前页的差异和相邻原文，关闭时清空文字并结束后台任务。保存进度只记录清单和核对标记，报告默认省略路径和摘要。

## 算法

按原文分行，分别保存每行末尾的 LF、CRLF、CR 和末行的换行状态。先匹配相同的行，再比较这部分的换行。两条匹配线之间的文字按顺序并排显示。行内用浏览器的 `Intl.Segmenter` 切分字素，重音、肤色和组合表情随整个字一起标记。

[匹配算法](../src/align.mjs)在行与字素两层共用。首尾相同时直接配对。中间部分按重复次数选择计算方式。

- 候选数最多为两侧长度之和的四倍时，记录右侧每个值的出现位置。逐个读取左侧的值，逆序更新各长度的最早结束位置，最后沿前驱找回配对。
- 重复很多时，每个 32 位整数记录 32 个位置的长度变化。用正反两个方向的结果确定中间分界，再分别求出两段配对。这样可以处理连续数万行的相同内容。

两种方法都取最长公共子序列。重复段落可能有多种同样长的配对，页面展示其中一种。每次只对当前页的六行变化及相邻上下文排版。

## 复核

[逐格动态规划对照](../tests/align.test.mjs)覆盖 132,496 组短输入，以及跨越 32 位边界的长序列。另取 104 份含空行、重复行、UTF-8 签名和不同换行的文件两两配对，从页面使用的差异结果还原目标文件，10,816 次均逐字节一致。

[三轮交接测试](../tools/pair-review.mjs)用同一批清单分别运行 1.1 和 1.2。320 组样例包含 124,286 条文件记录、60,211 条核对结果和 66,819 条补发变化。两版的进度和 1,280 份 CSV 一致。

[Node.js 24.18.1 实测](measurements/pair-review.json)对照了两次各 10,000 份文件的收件清单。先用四轮预热，随后交替运行两版各十二轮，每次计时后核对进度和完整报告。两端都已在内存中，补发核对的中位用时从 13.23 毫秒降到 4.77 毫秒。

## 打开样例与逐行对照

1.1 在点击示例后读取每份样例文件。1.2 在构建时扫描同一批文件，把三份清单装进离线页。两版都在点击后执行配对、生成九条记录。从点击开始计到列表完成首次布局，每版各十二轮，表中为中位数，单位毫秒。

| 浏览器 | 1.1 | 1.2 |
| --- | ---: | ---: |
| [Chromium 153](measurements/sample-chromium.json) | 29.25 | 5.45 |
| [Firefox 155](measurements/sample-firefox.json) | 40.5 | 6 |
| [WebKit 26.6](measurements/sample-webkit.json) | 111.5 | 5 |

原文对照另用两份 30,000 行的表格。三行记录数从 15 改成 16，另有 29,997 行从 CRLF 改成 LF。「只看正文改动」依次指向第 125、14,999 和 29,983 行。第二组文件有 32,767 行重复的「南湾」，唯一的「北湾」从首行移到末行。

下表单位为毫秒。用本地文件先生成清单，预热一次，记录七轮。打开对照从点击计到差异行排版完成，包含重读原件、核对摘要和比对文字。筛选与跳转各自计时。

| 浏览器 | 打开表格 | 只看正文 | 跳到下一处 | 打开重复行文件 |
| --- | ---: | ---: | ---: | ---: |
| [Chromium 153](measurements/text-chromium.json) | 39.6 | 0.8 | 0.6 | 72.2 |
| [Firefox 155](measurements/text-firefox.json) | 56 | 2 | 1 | 129 |
| [WebKit 26.6](measurements/text-webkit.json) | 62 | 14 | 15 | 135 |

## 实际读取目录

用同一台电脑交替运行两个版本各六轮。页面已载入，计时从选中文件或目录开始，到核对完毕后第二次动画帧回调为止。每轮都下载进度和报告，与命令行计算的结果逐项比对。表内为中位数，单位毫秒，左侧为 1.1，右侧为 1.2。

| 浏览器 | 一万条记录的清单 | 一万个小文件 | 768 个混合文件 |
| --- | ---: | ---: | ---: |
| Chromium 153 | 43.4 → 46.45 | [1,578.45 → 1,398.4](measurements/files-chromium.json) | [342.35 → 347.8](measurements/mixed-chromium.json) |
| Firefox 155 | 67 → 55.5 | [837 → 766.5](measurements/files-firefox.json) | [442.5 → 456](measurements/mixed-firefox.json) |
| WebKit 26.6 | 77 → 73.5 | [10,234 → 2,970](measurements/files-webkit.json) | [1,179.5 → 738.5](measurements/mixed-webkit.json) |

小文件合计 101,500 字节。每批都很快读完，1.2 可以一次处理更多文件，减少等待。混合目录合计 32,778,800 字节，同批文件的读取进度差别很大。两个版本都用 2 MiB 的读取缓冲区，1.2 在空出位置后继续读下一份文件。混合目录在 Chromium 和 Firefox 上略慢，在 WebKit 上节省约 441 毫秒。实测时间也受磁盘缓存和同机任务影响。

## 复现

在包含 [1.1 提交](https://github.com/Vickylines/dsh-purge/commit/40b11138f1905fa4d658d4867d2c2aacaf17b59d) 的完整代码树中，按[验证说明](verification.md)准备三个浏览器。两个样例目录由脚本在 .preview 下创建。原始记录里的 `streams.html` 对应 1.1，`review12.html` 是从本次压缩包取出的 `handoff.html`。

```sh
npm ci
npm run check
python tools/archive.py --check
node tools/scale-baseline.mjs
node tools/pair-review.mjs
node tools/scale-folder.mjs
node tools/scale-mixed.mjs
```

把以下命令中的 `chromium` 依次换成 `firefox` 和 `webkit` 即可复测。

```sh
node tests/text-browser.mjs chromium
node tools/open-example.mjs chromium
node tools/text-browser.mjs chromium
node tools/scale-browser.mjs chromium .preview/redelivery-test 6 .preview/reader-comparison/streams.html dist/handoff.html
node tools/scale-browser.mjs chromium .preview/mixed 6 .preview/reader-comparison/streams.html dist/handoff.html
```
