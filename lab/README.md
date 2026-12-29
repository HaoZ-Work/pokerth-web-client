# Poker Lab v0.2

私人机器人训练与复盘，基于 PokerTH Web Client 2.1.12-web.46（上游 1db855c）。使用现有 Node 模块和 pg，单独启动训练服务。原来的代理和多人服务器无需运行。无真钱、模型调用、广告或第三方分析上传。

## 使用

1. 用同一 Tailscale 用户的设备打开 DEV 地址，点「开始训练」，填昵称，点「连接」。要跟原来合并统计，请一直用同一个昵称。
2. 选择人数、盲注和机器人难度，创建牌桌。保留高级选项里的手牌记录。每手正常结束后自动上传。牌桌的「复盘」会另开窗口，未结束的对局不会暂停。
3. 首页可按昵称、人数、来源和场次过滤。逐手柱状图、列表都可打开牌谱。筛选后，上一手对照只使用同场相邻、两手都符合条件的样本。行为差异不能直接说明心理状态。
4. 迁移官网的牌局时，使用原浏览器的「高级选项 → 日志消息 → 管理日志 → 另存为…」，逐会话导出 .pdb。在本站首页点「导入牌谱」，可多选。推荐保留原始文件。只导入本人在座位 1 的训练日志。现有 PokerTH 日志窗口的导入仍只写入浏览器，集中归档请使用首页。

## DEV 安装

适用于已登录 Tailscale、有 systemd 用户服务、PostgreSQL 16 二进制和 Node 20 的 Linux 单用户主机。安装账号应为普通用户，长期运行需开启用户服务驻留。依赖遵循上游 package.json，使用仓库根目录。

```sh
npm install --ignore-scripts --no-audit --no-fund
bash lab/setup.sh
systemctl --user status poker-lab poker-lab-db
curl -fsS http://127.0.0.1:8786/api/health
tailscale ip -4
```

用输出的 IPv4 地址和 8786 端口访问。服务只绑定回环和 Tailscale IPv4，每 30 秒更新同一用户的设备清单。Tailscale 负责远程传输和身份。该服务信任本机进程及上述设备，所有昵称共享一个训练档案。不要接公网反代。应用数据通过 HTTP 在隧道内传送。设置和当前游戏仍在浏览器。未安装上游的离线缓存，打开新页面时需要保持连接。

使用 git 切换到目标版本后再次执行安装脚本更新。服务运行目录即当前工作树，静态资源直接从该目录提供。仓库及服务地址不包含个人牌谱。系统服务状态通过 journalctl --user -u poker-lab 查看。

## 数据边界与迁移

- PostgreSQL 仅在用户目录下的私有 Unix socket 上运行，端口号 55486，系统身份 peer 映射至角色 pokerlab。数据位于 ~/.local/share/poker-lab/db，库名 poker。不要将此目录或真实牌谱提交到 Git。
- 结构见 [001.sql](migrations/001.sql)。training_hand 表每行一手已完成的牌，保存摘要和 JSONB 牌谱快照，包含会话、玩家、动作、公开牌及本人的底牌。无外部表依赖。按会话的本地日期时间、场次序号、手号去重，冲突保留第一份。上游时间精度为秒，两设备同秒新开会话可能重合。不要同时在多台设备开始训练。
- 先运行向前兼容、幂等的迁移，再启动新版。已部署脚本保留，新增带递增编号的 SQL 文件。本版无旧表回填。新对局时间存为 timestamptz。原记录没有时区和逐手时间，导入时按浏览器时区解析会话时间。历史金额优先比较同场相邻手牌的起始筹码，其余按每轮投入和分池流水估算。旧版牌谱涨盲时可能沿用上一手盲注，本站已修正新牌局的记录。未记录的名次不推测，历史全押跟注与同手多人淘汰可能影响统计。
- 牌桌记录按动作保存收到事件的时间，轮到本人至动作确认的间隔包含预操作、定时和页面延迟。机器人难度及风格取自引擎。牌桌净变化来自实际结算前后筹码。所有指标是虚拟锦标赛描述统计。历史无时间间隔和机器人元数据时不补造。
- 正常结算后才排队，本地 localStorage 暂存未确认数据，约每 10 秒、重新联网或打开首页时重试。显示待传时勿清理网站数据，长期异常可另存 .pdb 后导入。手动导入每批 50 手，失败可重试。数据库长期保留，未配置站外备份。建议定期将下述备份存到个人受控位置。

```sh
umask 077
export PGHOST="$HOME/.local/share/poker-lab" PGPORT=55486
pg_dump -U pokerlab -d poker -Fc -f "$PGHOST/poker-$(date +%Y%m%d-%H%M%S).dump"
```

## 验收

在 DEV 专用集群首次建测试库，切勿在个人档案库跑浏览器测试。数据库测试用临时 schema，浏览器测试保留在测试库，便于检查。需要 Playwright Chromium，可通过 CHROMIUM 指定已有的浏览器路径。

```sh
export PGHOST="$HOME/.local/share/poker-lab" PGPORT=55486
createdb -O pokerlab poker_lab_test
psql -U pokerlab -d poker_lab_test -v ON_ERROR_STOP=1 -f lab/migrations/001.sql
node lab/db-test.mjs
node scripts/test-handlog.mjs
node scripts/test-bots.mjs
node scripts/test-engine-determinism.mjs
LAB_TEST_DB=poker_lab_test LAB_PORT=8787 node lab/server.mjs
# 在另一个终端执行
node lab/browser-test.mjs
```

验收覆盖建表、约束、重复上报、盲注和全押、创建牌桌、断线补传、重新载入、复盘、导出再导入及筛选。未来升级先在独立测试库保留旧数据执行迁移，比较记录数并重放测试牌。实际个人库仅做只读检查。没有 Staging 或 PROD 部署。
