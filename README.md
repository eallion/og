# OG 图片生成服务

Cloudflare Worker，构建时用 Satori + sharp 预生成 1200×630 的 Open Graph 图片，运行时只返回静态图片，不再实时渲染。

面向免费额度设计：

- 构建在 Cloudflare Workers Builds 免费计划内完成，不需要 Workers Paid。
- 图片是静态资源，请求静态文件不消耗 Worker CPU。
- `/api/og` 只做一次 manifest 查找并返回预生成的 JPEG，不再运行 Satori、sharp 或任何渲染器。
- 适合几百篇文章，一次构建全部生成。

项目使用 Cloudflare 新的 `cf` CLI；生产部署以 Cloudflare Dashboard 的 Workers Builds 为主。

> 示例中的 `og.example.com`、`blog.example.com`、`your-user/og` 是占位符，部署时替换成自己的域名和仓库。

## 用法

```text
GET https://og.example.com/api/og?title=你的标题
```

```html
<meta property="og:image" content="https://og.example.com/api/og?title=Hello%20World" />
```

带文章封面图：

```text
GET https://og.example.com/api/og?slug=your-post-slug
```

| 参数 | 说明 |
| --- | --- |
| `title` | 文章标题。构建时已经生成过该标题的图片时直接返回。 |
| `slug` | Ghost 文章 slug。用于查找构建时生成的图片。 |
| `v` | 可选的缓存版本号。改变它会让浏览器重新请求同一标题的图片。 |

不带 `title` 和 `slug` 时返回默认图片。`title` 优先于 `slug`；`title` 未命中时再尝试 `slug`。如果提供了 `slug` 但没有命中，返回 404；两者都没提供时返回默认图片。

### 状态码

| 状态 | 条件 |
| --- | --- |
| `200` | 返回预生成的 JPEG，或默认图片 |
| `404` | 使用了 `slug`，但构建产物里没有这篇文章 |
| `405` | 使用了 `GET`、`HEAD` 以外的方法 |
| `503` | `og-manifest.json` 不存在，通常是构建时没有生成图片 |

错误状态不会写入缓存。

### 响应头

| Header | 值 |
| --- | --- |
| `Content-Type` | `image/jpeg` |
| `Cache-Control` | `public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800` |
| `Access-Control-Allow-Origin` | `*` |
| `X-Content-Type-Options` | `nosniff` |

静态图片 `/og/*.jpg` 使用内容哈希文件名，直接访问时是一年 `immutable` 缓存；`/api/og` 因为 URL 稳定，只缓存一天。

## 工作方式

### 构建阶段

1. `scripts/generate-og.tsx` 通过 Ghost Content API 拉取全部已发布文章。
2. 每篇文章用标题、封面图、`updated_at` 和 `CARD_VERSION` 计算内容哈希。
3. 用 Satori 渲染卡片，再用 sharp 转成 JPEG。
4. 图片写入 `public/og/<slug>-<hash>.jpg`。
5. 同时生成 `public/og-manifest.json`，记录 slug -> 图片、标题 -> 图片、默认图片。
6. 部署时这些文件作为静态资源上传。

### 运行阶段

1. `/api/og` 读取 `og-manifest.json`，在 isolate 内缓存。
2. 用 `title` 或 `slug` 查找预生成的图片路径。
3. 通过 `ASSETS` 绑定取出 JPEG 并返回。
4. 不再加载字体、不再运行 Satori、不再运行图像编码。

因此免费计划 10ms CPU 也够用。真正消耗 CPU 的渲染只发生在构建阶段。

## 构建时生成

### 构建变量

构建脚本从环境变量读取配置。Cloudflare 中这些变量配置在 **Settings > Build > Build variables and secrets**，只在构建阶段可用，不是 Worker 运行时变量。

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `GHOST_URL` | 是 | Ghost 站点地址，例如 `https://blog.example.com`。 |
| `GHOST_CONTENT_API_KEY` | 是 | Ghost Content API Key，不是 Admin API Key。 |
| `SITE_NAME` | 否 | 图片上显示的博客/作者名称，默认 `My Blog`。 |
| `SITE_HANDLE` | 否 | 图片上显示的 ID，默认 `@yourname`；带不带 `@` 都可以。 |
| `AVATAR_URL` | 否 | 远程头像地址；不设置时使用 `scripts/assets/avatar.png`。 |
| `DEFAULT_BACKGROUND_URL` | 否 | 远程默认背景地址；不设置时使用 `scripts/assets/featured.jpg`。 |

本地开发写入 `.dev.vars`：

```env
GHOST_URL=https://blog.example.com
GHOST_CONTENT_API_KEY=your_content_api_key
SITE_NAME=My Blog
SITE_HANDLE=@yourname
# AVATAR_URL=https://blog.example.com/avatar.png
# DEFAULT_BACKGROUND_URL=https://blog.example.com/default-cover.jpg
```

`.dev.vars` 会被 `pnpm generate:og` 自动读取。

品牌变量会参与图片内容哈希：修改 `SITE_NAME`、`SITE_HANDLE`、头像或默认背景后重新构建，会生成新的文件名，不会命中旧缓存。

Worker 名称和自定义域名不属于品牌变量，它们在 `cloudflare.config.ts` 中配置；部署到其他账号时修改这一处。

### 生成命令

```bash
pnpm generate:og
```

输出：

```text
public/og/<slug>-<hash>.jpg
public/og-manifest.json
```

两个路径都已加入 `.gitignore`，不提交到 Git，由 Cloudflare 在构建时生成。

### 卡片版本

修改卡片布局、字体或生成逻辑后，提升 `scripts/generate-og.tsx` 里的 `CARD_VERSION`。这样所有文件名和 manifest 都会变化，已有缓存自然失效。

### 构建资源

字体、默认背景、头像放在 `scripts/assets/`，只在构建时使用，不再作为公开静态资源部署：

```text
scripts/assets/SmileySans-Oblique.ttf
scripts/assets/featured.jpg
scripts/assets/avatar.png
```

默认背景和头像可以被 `DEFAULT_BACKGROUND_URL`、`AVATAR_URL` 覆盖；字体固定使用得意黑。

## 本地开发

需要 Node.js 24+、pnpm。

```bash
pnpm install
cp .dev.vars.example .dev.vars
pnpm generate:og
pnpm dev
```

`pnpm dev` 实际执行 `cf dev`。打开：

```text
http://127.0.0.1:8787/api/og?title=你好
http://127.0.0.1:8787/
```

没有先执行 `pnpm generate:og` 时，`/api/og` 会返回 503，这是预期行为，因为运行时不渲染。

只构建、不上传：

```bash
pnpm build
pnpm exec cf deploy --dry-run
```

- `pnpm generate:og`：只生成图片和 manifest。
- `pnpm build`：生成图片后执行 `cf build`，输出到 `.cloudflare/output/v1/`。
- `pnpm typecheck`：只对 `src/` 做 TypeScript 检查。

## CLI

| 命令 | 作用 |
| --- | --- |
| `pnpm dev` | `cf dev`，本地开发 |
| `pnpm generate:og` | 构建时生成图片 |
| `pnpm build` | 生成图片并执行 `cf build` |
| `pnpm deploy` | 生成图片后执行 `cf deploy`，构建并部署 |
| `pnpm exec cf deploy --dry-run` | 只构建和检查，不上传 |

生产部署以 Cloudflare Dashboard 的 Workers Builds 为准，CLI 只用于本地开发和检查。

- `cloudflare.config.ts`：Worker 名称、入口、兼容日期、自定义域名和绑定。
- `wrangler.config.ts`：静态资源目录，`cf` 的 Wrangler bundler 读取。
- `cf` 固定在 `package.json` 的 `1.1.0`，构建时使用项目内的版本，不依赖全局安装。
- `wrangler` 仍保留在 devDependencies，因为 `cf` 的 Wrangler bundler 需要它；部署命令不再使用 Wrangler。

## 部署（完整过程）

### 前置条件

- `blog.example.com` 所在的 Cloudflare 账号和 zone。
- `og.example.com` 要作为 Worker 的 Custom Domain。
- 使用 Workers Free 计划即可，不需要 Workers Paid。
- GitHub 仓库 `your-user/og`。
- Ghost Content API Key。

免费额度核对：

| 项目 | 免费额度 | 示例用量 |
| --- | --- | --- |
| Workers Builds | 3,000 分钟/月，单次 20 分钟 | 一次构建约 1-3 分钟 |
| 构建机 | 2 vCPU，8 GB | 4 并发渲染 |
| Worker 请求 | 100,000 次/天 | `/api/og` 请求；静态图片不经过 Worker |
| 静态资源 | 20,000 个文件，单文件 25 MiB，请求免费 | 几百篇约 25-30 MB |
| Worker CPU | 10 ms/次 | 只做 manifest 查找，不渲染 |

### 首次部署

1. 确认 `og.example.com` 没有冲突的 CNAME 记录。Custom Domain 不能建在已有 CNAME 记录的主机名上；如有冲突记录，先处理。之后 Cloudflare 会自动创建 DNS 记录和证书。
2. 在 Cloudflare Dashboard 的 **Workers & Pages** 创建或选择 Worker，名称必须是 `og`，和 `cloudflare.config.ts` 里的 `worker.name` 一致。
3. 进入 **Settings > Build**，连接 GitHub 仓库 `your-user/og`。首次连接需要授权 Cloudflare 访问 GitHub。配置如下：

| 设置 | 值 |
| --- | --- |
| 生产分支 | `main` |
| Root directory | `/` |
| Build command | `pnpm generate:og` |
| Deploy command | `npx cf deploy` |
| Preview command | 开启预览时改为 `npx cf previews deploy` |

Build command 必须是 `pnpm generate:og`，不能留空。留空时不会生成图片，`/api/og` 会返回 503。也不要写 `pnpm build`，否则 deploy 阶段还会再构建一次。

Deploy command 使用 `npx cf deploy`。`npx wrangler deploy` 不读取 `cloudflare.config.ts`，不要使用。

4. 在 **Settings > Build > Build variables and secrets** 添加上表中的构建变量：至少 `GHOST_URL`、`GHOST_CONTENT_API_KEY`，再按需添加 `SITE_NAME`、`SITE_HANDLE`、`AVATAR_URL`、`DEFAULT_BACKGROUND_URL`。这些是构建变量，不是 Worker 运行时 Secret；不要加到 **Settings > Variables and Secrets**。添加后需要重新触发一次构建才会生效。
5. 在 **Settings > Domains & Routes** 确认 `og.example.com` 已作为 Custom Domain 添加。`cloudflare.config.ts` 的 `worker.domains` 也会在部署时声明这个域名。
6. 把代码推送到 `main`。Cloudflare 会自动安装依赖、运行 `pnpm generate:og`、构建并部署。
7. 等构建状态变成成功，访问验证地址检查。

Workers Builds 会自动安装依赖，不需要在 Build command 里再写 `pnpm install`。构建镜像默认使用 pnpm 9.10，仓库里的 `pnpm-workspace.yaml` 已包含 `packages` 字段，不会触发 `packages field missing or empty`。

Workers Builds 会自动生成用于部署的 build API token，不需要手动创建。

### 后续部署

之后只需要：

```bash
git push origin main
```

Cloudflare 会自动触发构建和部署。Secret、Custom Domain 和构建配置会保留，不需要重复设置。

文章新增、标题修改、封面修改都会在下一次构建时重新生成图片和 manifest。

### 内容更新后重建

Ghost 内容变化不会自动产生 Git 提交，所以不会自动触发这个仓库的构建。新增或修改文章后，需要主动触发一次 Worker 构建：

- 在 Cloudflare Dashboard 的 **Settings > Builds > Deploy Hooks** 创建一个指向 `main` 的 Deploy Hook，然后在 Ghost 的 Webhook 里配置 `post.published`、`post.published.edited`、`post.deleted`、`post.unpublished` 等事件调用这个 URL；或者用外部定时任务每天 POST 一次。
- 也可以直接在 Worker 的构建记录里手动重试/触发一次部署。
- 或者向仓库推送任意提交。

Deploy Hook 的 URL 本身就是凭证，不要公开。重建前，新文章通过 `/api/og?title=` 会返回默认图，通过 `?slug=` 会返回 404；重建后才会出现对应图片。

### 预览部署

如果开启了 Preview builds，Preview command 用：

```text
npx cf previews deploy
```

预览构建会使用 `isPreview` 为 `true` 的配置，并部署到对应的预览地址，不影响生产版本。

### 回滚

在 Worker 的 **Deployments** 里选择上一个正常版本回滚。也可以回退 Git 提交后重新推送，让 Cloudflare 重新构建。

## 部署后验证

检查图片：

```bash
curl -I "https://og.example.com/api/og?title=Hello%20World"
curl -o /tmp/og.jpg "https://og.example.com/api/og?title=Hello%20World"
file /tmp/og.jpg
```

预期：

- HTTP 200
- `Content-Type: image/jpeg`
- 文件是 1200×630 JPEG
- `Cache-Control: public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800`

检查状态码：

```bash
curl -sS -o /dev/null -w "%{http_code}\n" "https://og.example.com/api/og?slug=your-post-slug"
curl -sS -o /dev/null -w "%{http_code}\n" "https://og.example.com/api/og?slug=missing"
curl -sS -o /dev/null -w "%{http_code}\n" -X POST "https://og.example.com/api/og?title=test"
```

预期：第一个 `200`，第二个 `404`，第三个 `405`。

检查静态图片缓存：

```bash
curl -I "https://og.example.com/og/your-post-slug-xxxxxxxx.jpg"
```

预期 `Cache-Control: public, max-age=31536000, immutable`。

检查 manifest：

```bash
curl "https://og.example.com/og-manifest.json" | head
```

manifest 应该包含 `default`、`slugs`、`titles`。

## 缓存

- 静态图片 `/og/*.jpg`：`max-age=31536000, immutable`。文件名带内容哈希，图片内容变化时 URL 自动变化。
- manifest `/og-manifest.json`：`no-cache`，每次构建后重新读取。
- API `/api/og`：`max-age=86400, s-maxage=86400, stale-while-revalidate=604800`。URL 稳定，所以浏览器缓存一天。
- `CARD_VERSION` 变化时，图片文件名和 manifest 全部变化，已有缓存自然失效。
- 只刷新某一张图，在 API URL 上加 `v=2` 这类参数。
- 修改标题本身就会改变 `title` 参数；重新构建后 manifest 指向新文件。
- 社交平台还会缓存 OG 图片；必要时同时更换 `v` 参数。
- 如果博客可以直接引用 `/og/<hash>.jpg`，静态图片的缓存可以做到一年；继续用 `?title=` API 则浏览器缓存一天。

## 结构

```text
cloudflare.config.ts      Worker 名称、域名、绑定
wrangler.config.ts        静态资源目录（cf 的 Wrangler bundler）
scripts/generate-og.tsx   构建时拉取 Ghost、渲染 JPEG、生成 manifest
scripts/assets/           字体、默认背景、头像（只在构建时使用）
src/index.ts              运行时 API，只查 manifest 和返回静态图片
src/ghost.ts              Ghost Content API，构建时使用
src/card.tsx              卡片布局，构建时使用
src/title.ts              标题清洗与字号计算
src/types.ts              Env、GhostPost、OgManifest 类型
public/_headers           静态图片缓存头
public/index.html         首页示例
public/og/                构建产物，gitignored
public/og-manifest.json   构建产物，gitignored
```

## 限制

- 图片尺寸固定为 1200×630。
- 只接受 `GET` 和 `HEAD`，其他方法返回 405。
- 不接收任意图片 URL，封面图只来自 Ghost Content API，避免 SSRF。
- `/api/og` 只返回构建时已经生成的标题；未知标题回退默认图片，不再实时渲染。
- 卡片使用统一的 `SITE_NAME` 和 `SITE_HANDLE`，不按文章作者动态切换；多作者站点需要额外扩展。
- 得意黑不包含所有汉字，`龘`、`㐀` 这类字会显示豆腐块。
- 适合几百篇文章；数量大幅增加时需要重新评估构建时间。

## 排障

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 构建失败，提示缺少 `GHOST_URL` 或 `GHOST_CONTENT_API_KEY` | 构建环境没有变量 | 在 **Settings > Build > Build variables and secrets** 添加 |
| 构建失败，Ghost API 返回 401/404 | URL 或 Content API Key 错误 | 检查 `GHOST_URL` 和 Key，确认不是 Admin API Key |
| `/api/og` 返回 503，提示 OG images are not built | Build command 没有生成 manifest | 把 Build command 设为 `pnpm generate:og` |
| `/api/og?title=` 返回默认图 | 标题不在 manifest 里 | 确认文章已发布，重新构建；非文章页面使用默认图是预期 |
| 图片显示 `My Blog` 或 `@yourname` | 没有设置 `SITE_NAME` 或 `SITE_HANDLE` | 在 Build variables 中设置后重新构建 |
| 远程头像/背景没有生效 | `AVATAR_URL` 或 `DEFAULT_BACKGROUND_URL` 拉取失败 | 检查 URL、Content-Type 和构建日志，失败时会回退本地文件 |
| `/api/og?slug=` 返回 404 | slug 不在构建产物里 | 检查 Ghost slug，重新构建 |
| 图片内容没有更新 | 浏览器或社交平台缓存 | 加 `v=2`，或重新构建后使用新哈希 URL |
| 构建失败，提示 Worker 名称不匹配 | Dashboard Worker 名称和 `cloudflare.config.ts` 的 `worker.name` 不一致 | 两边都改成 `og` |
| 部署失败，提示找不到 Wrangler 配置 | Deploy command 还是 `npx wrangler deploy` | 改成 `npx cf deploy` |
| `packages field missing or empty` | pnpm 9 看到没有 `packages` 字段的 workspace | 确保 `pnpm-workspace.yaml` 含 `packages: ["."]` |
| Custom Domain 添加失败 | `og.example.com` 已有 CNAME 记录 | 处理冲突的 DNS 记录后重新部署 |
| 构建超时 | 图片数量或封面图下载过慢 | 几百篇通常 1-3 分钟；检查 Ghost/CDN 网络 |
| 预览构建失败 | Preview command 还是默认的 Wrangler 命令 | 改成 `npx cf previews deploy` |
| `pnpm generate:og` 本地失败 | `.dev.vars` 缺少 Ghost 变量 | 补齐 `.dev.vars` 后重试 |

## 官方文档

- <https://developers.cloudflare.com/workers/ci-cd/builds/configuration/>
- <https://developers.cloudflare.com/workers/ci-cd/builds/deploy-hooks/>
- <https://developers.cloudflare.com/workers/platform/limits/>
- <https://developers.cloudflare.com/workers/static-assets/headers/>
- <https://developers.cloudflare.com/workers/configuration/routing/custom-domains/>
- <https://developers.cloudflare.com/cf/wrangler/migrate/>
- <https://developers.cloudflare.com/cf/projects/>
