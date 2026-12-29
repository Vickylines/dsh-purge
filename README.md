# 交付文件核对台

用一份清单回答三个问题。收到的资料齐全吗？同名文件的内容变了吗？哪些文件只是换了位置？

发送方生成清单，接收方在浏览器里选择本机目录。两方也可以各自生成清单，再把两份清单带到同一台电脑核对。文件按字节读取，页面可离线使用。

## 先试一份样例

使用 Node.js 22.14 或更高版本。

```sh
npm ci
npm run check
```

打开 `dist/handoff.html`，选择“试一试滨海手册样例”。

1. 展开“资料/样点表.csv”。两份表格都是 37 字节，南湾的记录数从 15 改成了 16。
2. 查看“路径变化”。地图移到了“图片”目录，内容相同。
3. 展开带“多份同内容”标签的图注，选择“只看这组相同内容”。两份旧图注都能对应同一个新文件，核对台保留三条原始记录。
4. 标记已核对的文件，保存进度。关掉页面后，可以从进度文件恢复两侧清单和标记。

两边各有 10 份文件。核对结果为内容改变 2 份、路径变化 1 份、缺少 3 份、新增 3 份、一致 4 份。收到的版本总共多 12 字节。

## 随资料提供核对页

```sh
node cli.mjs scan ./delivery ./before.json
npm run build -- --with-list ./before.json
```

把 `dist/receipt.html` 和 `delivery` 文件夹并列交付。接收方打开核对页，在“收到后”选择收到的文件夹。随附页面内含交付前的相对路径、字节数和 SHA-256，发送前请检查文件名是否适合分享。

也可在普通版页面两侧分别选择文件夹或已有清单。选文件夹会保留子目录，直接多选文件只保留文件名。核对完成后，摘要给出总量和复核进度。CSV 默认按序号列出每条记录，勾选后可附上路径和完整摘要。

## 命令行

```sh
npm run sample
node cli.mjs scan .preview/before .preview/first.json
node cli.mjs scan .preview/after .preview/second.json
node cli.mjs compare .preview/first.json .preview/second.json --csv .preview/report.csv
node cli.mjs review progress.json --csv reviewed.csv --paths
```

`scan` 将清单写到被扫描目录之外。命令行输出使用新文件名。`progress.json` 代表从页面下载的进度文件。

| 返回值 | 含义 |
| --- | --- |
| 0 | 操作成功 |
| 1 | 指定了 `--strict`，且两份清单存在差异 |
| 2 | 参数、文件读写或清单格式出错 |

`--strict` 可用于 `compare` 和 `review`。复核标记只记录人工处理进度。

## 核对范围

清单覆盖常规文件。空目录、文件权限和时间戳在范围之外。工具会略过常见本机配置、缓存和依赖。请查看两侧的略过数量和[完整规则](docs/method.md)。清单和进度文件包含相对路径，适合在约定的接收方之间传送。发布者身份请通过可信渠道或发布签名核对。

本分支独立实现通用文件核对工具。浏览器版采用 [@noble/hashes](https://github.com/paulmillr/noble-hashes) 计算增量摘要，页面底部附带该组件的许可文本。

[实现与复测](docs/method.md)
