# PHTI 真人试测

GitHub Pages 只负责页面。答卷提交走独立的 Cloudflare Worker，原始数据存在私有 D1。网站只查询 `/v1/stats` 的人格合计，不返回逐人答卷或逐题分布。管理员仍在本机通过已授权的 Wrangler 读取答卷并生成完整汇总。

## 查看汇总

在仓库根目录运行。需要 Python 3.9+ 和 Node.js 24。所有模式只写汇总，不导出逐人答卷。避免将汇总发到公共位置，小样本可能暴露个人选择。

```sh
python3 scripts/philosophy/analyze.py --sample
python3 scripts/philosophy/analyze.py --remote
python3 scripts/philosophy/analyze.py --remote --first-only
```

- `--sample` 使用 50 份模拟角色答卷，输出到 `~/PHTI-reports/sample/`，不会连接数据库。模拟答卷没有用时和反馈记录。
- `--remote` 读取当前题库版本的自愿提交记录，输出到 `~/PHTI-reports/pilot/`。仅查询，不清空 D1。按序号分页，固定本次开始时的上界。运行时需联网，有效 Wrangler 授权及本机配置。授权过期时在下面的目录重新登录。
- `--first-only` 仅保留自报第一次作答的人，输出到 `~/PHTI-reports/pilot-first/`。未填不纳入。使用 `--out` 可指定站点仓库外的私有目录。每次运行更新同名文件。
- 用浏览器直接打开输出目录的 `index.html`。同目录的六份 CSV 提供概况、逐题统计、配对统计、人格、反馈和交叉表。输出不含个人编号或原始答卷。样本只代表主动提交者，不能用于计算访问到完成的转化率。

## 怎么读

1. **题目**　正负按题库方向换算，选项计数按显示顺序。分开率是已回答此题的两人组合中落在相反方向的比例。居中计入分母，跳过不计入。信息熵按原始选项数归一化。独有分开对数统计全答者之间仅这一题方向相反的组合，和历史角色复算的可比门槛不同。全答者少于两人时留空。改选人数按改过至少一次计算，难选人数来自用户勾选。
2. **反差**　用同一人两题的配对，按双答计算同向、含中间、反向。分别以信念正向和负向的双答者为分母，看两种方向的反差。交叉表保留强弱。第 13 题按旅费去向取 ±1，动机分列，不与五档题比较绝对差。情境选择是自报的设想。
3. **画像**　调用当前网页的计分模块，统计并列组合、暂不定型、前两名分差和自评。未评分的人不进入评分平均值。自报的认同度不能证明测验有效。
4. **分组**　第一版只运行 v0.2.0 题库，不混入其他版本。变更题库或计分前应先保存对应版本的计分模块及汇总，并同步更新 submission.mjs 和 analyze.py 的版本。网页发布版本与题库版本分开。

## 同意和保存

- 首页不再收集试测同意。答题时在本地记录每题前台时间和改选次数，页面隐藏及打开对话框期间暂停。用时以秒计，每题累计最多 600 秒，改选最多 99 次。未进入的题用时为空。跳过用 null。看完报告后，点「提交并查看对照」才表示同意并上传这轮选择、用时和改选次数。不提交则全部留在本机。
- 答卷提交成功后，报告显示这一型的平滑占比、这份答卷得分最接近的另外三型，以及得分最低且为负的反面型。占比按 `(该型计数 + 300 × 空间初始比例) / (提交份数 + 300)` 计算。空间初始比例来自均匀随机全答卷，并列按人数平分，不是玩家普查。用户可选填反馈并补进同一轮。不填也不影响已提交的答卷。请求不带 Cookie、来源页、姓名、联系方式、自由文本、设备或广告标识。用每轮随机 UUID 作为去重键。同一轮再次提交会更新这一行，不新增记录。提交后的改选只影响本机结果。不同轮次无法可靠地识别为同一个人。和站点的访问统计相互独立。
- 数据库只存流水号、随机编号、UTC 接收日期和固定格式的答卷。Worker 按来源 IP 做短期限流，不写入答卷，也不记录请求体。来源限制、格式校验和限流只能降低误用，不证明每个提交者都是真人。默认关闭 Worker 可观测性。Cloudflare 的基础设施仍需处理网络请求。
- 每天 UTC 04:17 清理接收日期早于或等于当前 UTC 日期减 90 天的记录。定期在 Cloudflare 检查 Cron 执行状态。清空浏览器记录不撤回已提交的答卷。本机汇总单独管理。

## 维护

已有数据库和 Worker 无需重新创建。在新机器上切到 `scripts/philosophy/collector`，安装与锁文件一致的 Wrangler，使用本人账户登录。不要将凭据、数据库配置或真实答卷提交给 Git。

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm exec wrangler login --use-keyring --scopes account:read user:read workers_scripts:write d1:write
pnpm exec wrangler d1 list
```

首次配置时复制 `wrangler.example.json` 为已忽略的 `wrangler.json`，只在本机填入 `phti-responses` 的数据库 ID。管理命令也可直接用 `node node_modules/wrangler/bin/wrangler.js` 代替 `pnpm exec wrangler`。

```sh
pnpm exec wrangler d1 migrations apply phti-responses --local
pnpm exec wrangler dev --local
```

确认有新迁移时才对线上使用 `d1 migrations apply phti-responses --remote`。Worker 或共享校验模块变更后，用 `pnpm exec wrangler deploy` 发布。GitHub Pages 不会自动部署 Worker。新域名需同步更新 worker.mjs 允许的来源，以及 philosophy/study.mjs 的提交地址和统计地址。

在仓库根目录验证。以下测试不连接线上数据库。

```sh
node --test scripts/philosophy/test.mjs scripts/philosophy/collector/test.mjs
python3 -B scripts/philosophy/test_analysis.py
```
