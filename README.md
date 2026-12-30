# 交付文件核对台

两次收到的滨海手册都是 10 份文件、495 字节。「路线.md」也都是 43 字节。第二版却把集合地点从灯塔换成了码头。

展开「路线.md」，点「对照原文」。两次收件的文字并排列出，改动的字会标上底色和下划线。切换到「原件与本次」，还能看到第一次加上的行走路线。

![上次在灯塔集合，本次改为在码头集合。两份路线文件都是 43 字节](docs/meeting.png)

[下载离线版](https://github.com/Vickylines/dsh-purge/raw/refs/heads/codex/portfolio-20261226/docs/Handoff.zip)　[原文对照与实测](docs/text.md)　[配对规则](docs/method.md)　[性能与复测](docs/verification.md)

## 试用一次补发

解压后打开 `handoff.html`，选择「试一试滨海手册样例」。

1. 展开「资料/样点表.csv」，点「对照原文」。南湾的记录数从 15 改成了 16。按 Esc 返回清单。
2. 勾选样点表、路线和礁石滩地图，点「试用补发」。
3. 在「再次变化」里找路线，比较两次收到的原文。地图的路径变化与上次相同，沿用核对标记。样点表已恢复原样。
4. 打开「不再单列」里的「图注/说明.txt」。北湾图注回到了原位，剩下的图注可以和南湾底稿一一对应，计入路径变化。

![补发版本中的路线再次改动，地图沿用上次核对标记](docs/recheck.png)

## 核对自己的资料

发送方在「交付前」选择文件夹，下载清单。接收方打开这份清单，在「收到后」选择本机目录。两侧也可以直接各选一份文件夹，或各打开一份清单。

- **对照原文**按行比较同一路径的两份 UTF-8 文件。勾选「只看正文改动」跳过整批换行变化。恢复进度后，可选择原件重新对照。
- **查找**支持任一侧的相对路径或摘要片段。选文件夹保留子目录，直接多选只保留文件名。
- **保存进度**记录两侧清单和核对标记。下次打开页面，选择「恢复进度」即可接着处理。
- **核对补发**使用补发后的完整文件夹或清单。进度保留最近两次收件，随时可以回到上次。
- **导出报告**提供数量摘要、本次清单 CSV 和两次收件 CSV。勾选后才会在 CSV 中加入相对路径和完整摘要。

## 随资料提供核对页

使用 Node.js 22.14 或更新版本。

```sh
npm ci
npm run check
node cli.mjs scan ./delivery ./before.json
npm run build -- --with-list ./before.json
```

把 `dist/receipt.html` 放在 `delivery` 文件夹旁。收件人打开核对页，只需选择收到的目录。页面内含初始清单，适合交给约定的收件人。对外分发通用工具时使用 `dist/handoff.html`。

## 命令行

下面的命令生成示例文件夹，完成首次核对、补发核对和报告导出。

```sh
npm run sample
node cli.mjs scan .preview/before .preview/first.json
node cli.mjs scan .preview/after .preview/second.json
node cli.mjs scan .preview/redelivery .preview/third.json
node cli.mjs compare .preview/first.json .preview/second.json --progress .preview/review.json
node cli.mjs recheck .preview/review.json .preview/third.json .preview/next.json
node cli.mjs review .preview/next.json --round --csv .preview/changes.csv
```

清单保存在扫描目录之外。输出使用新文件名。命令行和浏览器共用清单与进度格式。去掉 `--round` 可导出本次完整清单。加上 `--paths` 可在 CSV 中列出路径与摘要。

| 返回值 | 含义 |
| --- | --- |
| 0 | 操作成功 |
| 1 | 指定了 `--strict`，且本次清单存在差异 |
| 2 | 参数、文件读写或清单格式出错 |

`compare`、`recheck` 和 `review` 支持 `--strict`。复核标记记录人工处理进度，返回值取决于当前文件差异。

## 核对范围

清单覆盖常规文件。工具略过常见本机配置、缓存和依赖，两侧会各自显示略过的数量。空目录、权限和时间戳在比较范围之外。请通过可信渠道获取原始清单，通过发布签名核对发布者身份。

本分支从空白代码树独立开发，提供通用文件核对工具。浏览器使用 [@noble/hashes](https://github.com/paulmillr/noble-hashes) 计算增量摘要，页面底部附带该组件的许可文本。
