# Hachile Vote

<div align="center">
  <img alt="JavaScript" src="https://img.shields.io/badge/language-JavaScript-f7df1e">
  <img alt="8 种界面语言" src="https://img.shields.io/badge/languages-8-7554ef">
  <img alt="6 个 API 测试" src="https://img.shields.io/badge/API_tests-6-15966d">
  <img alt="MIT" src="https://img.shields.io/badge/license-MIT-blue">
</div>

[发起投票](https://vote.hachile.org/) | [我的投票](https://vote.hachile.org/#mine)

## 目录

[介绍](#介绍) / [界面语言](#界面语言) / [使用方法](#使用方法) / [本地运行](#本地运行) / [接口](#接口) / [部署](#部署) / [参与贡献](#参与贡献) / [许可证](#许可证)

## 介绍

Hachile Vote 用于社群表决、活动选址和会议排期。发起人设置选项和截止时间，把链接发到群里，参与者打开链接即可投票。网站不提供公开投票列表，拿到链接的人均可访问对应投票。

前端是 GitHub Pages 上的静态页面，源码位于 [docs](docs/)。[Cloudflare Worker](worker/index.js) 负责校验、计票和管理权限，投票与选票保存在 [D1 数据库](worker/migrations/0001_polls.sql)。

## 界面语言

[简体中文](https://vote.hachile.org/) / [繁體中文](https://vote.hachile.org/fz/) / [English](https://vote.hachile.org/en/) / [日本語](https://vote.hachile.org/ja/) / [한국어](https://vote.hachile.org/ko/) / [Deutsch](https://vote.hachile.org/de/) / [Français](https://vote.hachile.org/fr/) / [Italiano](https://vote.hachile.org/it/)

从右上角的地球图标切换界面语言。分享链接保留当前语言和投票编号。不同语言共用同一份投票，标题、说明和选项保留发起人填写的原文。同一标签页内切换语言会保留创建草稿。

## 使用方法

1. 打开「发起投票」，输入标题和 2 至 20 个不同选项。可用模板、批量粘贴或拖动排序。预览中的试投不写入数据库。
2. 选择单选或多选，设置最多可选项数、截止时间和结果可见性。自定义时间按浏览器所在时区输入。
3. 点击「创建并分享」，复制生成的链接。参与者提交后无法改票。多选时，各选项得票率均以参与人数为分母，因此相加可能超过 100%。
4. 在创建投票的浏览器中打开「我的投票」，可复制链接、提前结束或删除投票。选用「结束后可见」时，结束前连发起人也只能看到参与人数和自己的选择。
5. 在投票页点击星标后，可从[我的投票](https://vote.hachile.org/#mine)中的「收藏的投票」重新访问，或取消收藏。失效的链接也能移除。

**UniGun 收藏**　访客收藏保存在本机的 `vote:favorites:v1`。登录 [UniGun](https://unigun.hachile.org/) 后，新收藏会跨设备同步。已有的访客收藏需点击「导入本机收藏」并确认，退出本站后会重新显示本机收藏。同步仅包含所选投票的编号。知道编号即可打开对应链接，请谨慎收藏。列表直接向投票服务匿名读取标题，不附带投票或管理凭据。

投票无需登录。发起和参与记录、所选选项、投票正文、投票凭据及管理凭据都不会同步到 UniGun。登录或导入收藏不会授予管理权，也不影响计票与重复投票限制。

**使用范围**　浏览器在本地保存随机投票凭据、管理凭据与历史记录。数据库按投票分别保存凭据哈希和选票。每份投票凭据只计一票。清除站点数据、更换浏览器或设备会丢失管理权限，也可能再次投票。适合日常征集意见，无法验证每位参与者的真实身份。请勿在题目和选项中填写敏感信息。

## 本地运行

使用 Node.js 24、npm 和 Python 3。在仓库根目录打开两个终端。

第一个终端初始化本地数据库，启动 API。

```sh
cd worker
npm ci
npm test
npm run db:local
npm run dev
```

第二个终端启动静态页面。

```sh
python -m http.server 8076 --bind 127.0.0.1 --directory docs
```

访问 [本地投票页](http://127.0.0.1:8076/)。本地前端自动连接同一主机的 8787 端口。可以在另一个浏览器中打开分享链接，验证投票、查看结果和提前结束的流程。

默认开发地址支持访客收藏。联调 UniGun 时，保持 8787 端口的本地投票 API 运行，在 `http://localhost:18787/` 启动 UniGun，用以下命令替换第二个终端的命令，然后访问 [本地收藏页](http://localhost:18800/#mine)。

```sh
python -m http.server 18800 --bind 127.0.0.1 --directory docs
```

## 接口

线上地址为 `https://vote-api.hachile.org`。写请求使用 JSON，生产环境允许的网页来源为 `https://vote.hachile.org`。所有凭据均由浏览器生成，长度为 32 个随机字节，编码成 64 个小写十六进制字符。分享链接只含投票 ID。

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| GET | `/api/health` | 检查数据库连通性 |
| POST | `/api/polls` | 创建投票，提交 UUID v4 格式的 `id`、`title`、`description`、`options`、`multiple`、`maxChoices`、`endsAt`、`hideResults`、`ownerToken` 和 `voterToken` |
| GET | `/api/polls/:id` | 读取投票，可通过 `X-Voter-Token` 和 `X-Owner-Token` 查询当前选择与管理权限 |
| POST | `/api/polls/:id/votes` | 提交 `voterToken` 和选项下标数组 `choices`，下标从 0 开始 |
| POST | `/api/polls/:id/close` | 提交 `ownerToken` 和 `voterToken`，提前结束 |
| DELETE | `/api/polls/:id` | 提交 `ownerToken`，删除投票及其选票 |

标题和单个选项上限为 100 个 UTF-16 代码单元，描述上限为 1000。单选的 `maxChoices` 为 1。截止时间使用带时区的 ISO 8601 字符串，或用 `null` 表示不限时。未到公布时间时，接口返回的 `counts` 为 `null`。重复提交相同选择不会增加票数，尝试改票返回 HTTP 409。

## 部署

- 前端由 GitHub Pages 从 `main` 的 `/docs` 发布。自定义域名记录在 [CNAME](docs/CNAME)。
- 后端在 [wrangler.jsonc](worker/wrangler.jsonc) 中将 D1 绑定为 `DB`。在 `worker` 下登录有权限的 Cloudflare 账号后，依次使用 `npm run db:remote` 和 `npm run deploy` 迁移和发布。生产环境不要启用 `LOCAL_DEV`。
- 独立部署副本时，请先创建自己的 D1 数据库，替换数据库标识、Worker 路由、[网页来源限制](worker/index.js)、[API 地址](docs/api.js) 和 Pages 域名。

## 参与贡献

页面模板位于 [src/index.html](src/index.html)，翻译位于 [src/locales](src/locales/)。修改模板或文案后，在仓库根目录运行以下命令，连同生成的八份 HTML 一起提交。检查会核对翻译键、占位符和发布文件。

```sh
node tools/build.mjs
node tools/build.mjs --check
```

提交变更前请在 `worker` 中执行 `npm test`。测试使用 Node.js 内置 SQLite，覆盖凭据、重复投票、结果可见性、截止时间、输入校验与跨域限制。涉及页面的修改请同时检查桌面和手机布局。

## 许可证

项目代码采用 [MIT 许可证](LICENSE)。页面图标来自 Lucide，详见 [Lucide 许可声明](docs/lucide-LICENSE.txt)。
