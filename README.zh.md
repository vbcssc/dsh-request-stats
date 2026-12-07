# dsh-request-stats

给 dsh Web GUI 用的「请求统计」插件：设置页里一列一列地看这台机器上每一次模型请求的
用量、费用与延迟。Host 在请求流式返回的当下就完成测量并落盘，所以这是一份跨会话、
跨重启保留的全机历史，而不是当前这场对话的用量。

## 页面显示什么

每次settle 的请求一行，最新在上：

| 列 | 内容 |
|---|---|
| 模型 | 模型 id，下面一行是它的 provider 线路 |
| 分组 | 普通对话是「对话」，插件自己发起的调用（摘要、标题）是「辅助」并标出用途 |
| TOKEN | `↓` 计费输入、`↑` 输出，第三行是合计 |
| 费用 | 按配置的单价算出的金额；算不出时写明原因 |
| 延迟 | 首字、总耗时、输出 TPS |
| 时间 | 本地发起时刻；未正常结束的请求另起一行写明原因 |

表格上方三张卡片汇总本机已记录的请求数、TOKEN 与总费用。

## 费用是配出来的，不是猜的

dsh 本身不带模型价目表，而写死一份价格表等于替你假定了一个你未必实际支付的费率。
所以插件交付的是一张空价目表加一个编辑区：输入、缓存读取、缓存写入、输出，按每百万
TOKEN 计价。

线路没有单价显示「未定价」；只配了部分档位、而这次请求用到了没配的档位时显示
「缺单价」。这两种都不计入总费用，总费用卡片会写明有几条被排除在外——**不会让一个
残缺的合计看起来像一个便宜的合计**。

## 指标怎么读

- **首字**：从发起请求到第一个*可见*增量。推理增量算，tool-call 的参数碎片不算：
  回答还没开始的请求，就还没有首字。
- **总耗时**：从发起请求到流结束，包含 provider 开始作答前的排队与传输时间。
- **输出 TPS**：输出 token 除以解码窗口（首字到结束），因为这才是该速率描述的区间。
  没有首字就没有解码窗口，此时不报速率而不是报一个无穷大。窗口短于 100ms 也不报：
  provider 在一个时钟刻度内把整段吐完时，那个数字描述的是时钟精度而非吞吐。
- 流在没有终止块的情况下结束，记为 `STREAM_TRUNCATED`，避免 provider 断开连接就从统计里消失。

## 配置

| 字段 | 默认值 | 含义 |
|---|---|---|
| `retentionDays` | `30` | 请求在历史中保留的天数，更早的会被清理 |
| `flushDelayMs` | `2000` | 请求落盘前的等待时长 |
| `maxPageSize` | `500` | 列表路由单页上限 |
| `currency` | `USD` | 单价的计价币种；会写在列头里，避免金额被当成另一种货币 |
| `path` | `<dsh home>/request-stats/<profile>/requests.json` | 文档位置；每个 profile 一份，互不覆盖 |

```yaml
- id: request-stats
  name: dsh-request-stats
  config:
    retentionDays: 90
```

记录与价目表在同一个 JSON 文档里，原子写入（先写同级临时文件再 rename），所以写入
被打断最多损失最近一次 flush，而不是整份历史。本版本读不懂的文档会带警告丢弃，不会
被误读。

## 路由

两条都挂在宿主已有的鉴权 `/api` 通道上：

- `GET /api/request-stats/requests?limit=&offset=` —— 一页列表，附带全量总计与当前价目表。
- `GET /api/request-stats/prices` —— 价目表。
- `POST /api/request-stats/prices` —— 整表替换。跨站写入返回 403；清空某线路的全部字段
  就是删除该线路的单价。

## 对模型的影响

插件不增加任何工具、不注入任何提示词。模型看到的请求与没装插件时完全一致：测量只是
包了一层流，每个 chunk 原样转发，结束后才写自己的存储。这里不向任何会话日志追加事件，
也不进入任何对话历史。

## 安装

```sh
cd <本目录>
pnpm install --offline
pnpm build
```

然后在 profile 里指向本包并重启该 profile 的宿主：

```yaml
# profile 的 package.json
"dependencies": { "dsh-request-stats": "link:<本目录绝对路径>" }
```

```yaml
# profile 的 cordis.patch.yml
- insert:
    - id: request-stats
      name: dsh-request-stats
      config: {}
```

## 检查

```sh
pnpm test     # 记录器、计价、存储、路由
pnpm check    # 已构建的浏览器半：loader id、导出、基线导入
```
