# dsh-turn-cost

在 DeepSeek Harness 的聊天里，给**每条已完成的回复**显示这一轮的消耗金额：位置在回复底部操作行（复制 / 点赞 / 转发 / 用量 / 时间）的**上方单独一行、左对齐**；并且**始终显示**——历史回复的操作行默认淡出、悬停才出现，这行金额不受影响，一直可见：

```
☀ 本轮消耗 ¥0.027
```

行首图标表示这一轮按哪个时段计价：**太阳 = 高峰时段**（单价 ×2），**月亮 = 空闲时段**。金额按**这一轮回复的真实 token 用量**（输入未命中缓存、缓存命中、输出）和配置的**单价**计算；鼠标悬停可看到模型、时段、逐项单价与金额。

与 DSH 自带的「用量 2M tok」不同：自带用量是**当前整个会话**的累计值，本插件给的是**每一轮回复各自**的花费。

## 工作原理

- Host 半边（`index.js`）把单价配置注册成会话投影 `turnCost`，随连接下发给页面。
- Client 半边（`client.js`）在 `conversation.chat.turnTail` 槽位渲染这一行；用量取自本轮 `turn-tail` 数据里 DSH 已经算好的精确 provider usage，不额外请求模型，也不写任何文件。
- 投影缺失时，Client 用内置默认价照常显示。
- 没有配置单价的模型**不会**被猜成默认价：这一行显示 `¥—` 与 token 数，悬停说明原因。

## 配置（可选）

插件行已经装在 profile 里；改配置请编辑**你的 profile patch**（升级插件不会覆盖它）：

`%USERPROFILE%\.dsh\profiles\<profile>\cordis.patch.yml`

在文件末尾加上（或合并进已有的同名行）：

```yaml
- id: dsh-turn-cost
  name: dsh-turn-cost
  config:
    currency: '¥'
    peakPricing: true          # 是否启用峰谷价（默认 true）
    peakMultiplier: 2          # 高峰价 = 基础价 × 该倍数
    peakHours: [[9, 12], [14, 18]]   # 北京时间的高峰时段，分钟忽略
    offPeakDates: ['2026-10-01']     # 全天按空闲价计的日期（法定节假日），YYYY-MM-DD
    defaultModel: deepseek-flash     # 本轮没有模型归属时用哪一档价
    models:
      deepseek-flash:      { input: 1,   cacheRead: 0.02, cacheWrite: 1,   output: 4 }
      deepseek-v4-pro:     { input: 4.5, cacheRead: 0.15, cacheWrite: 4.5, output: 13.5 }
      my-model:            { input: 2,   cacheRead: 0.2,  cacheWrite: 2,   output: 8 }
```

配置在插件激活时读取，**改完需要重启 DSH**（只刷新页面不会重新读取 Host 配置）。

- 单位：**每 100 万 token 的价格**（与官方价目一致）；`cacheWrite` 省略时按 `input` 价计。
- `models` 会与内置表合并，只写要改/要加的模型即可；查找时不区分大小写，支持子串匹配（例如 `deepseek-v4-pro` 可命中 `deepseek-v4-pro-0901`）。
- 默认价目（2026-09 官方基础价，高峰 ×2）：Flash `0.02 / 1 / 4`（缓存命中 / 未命中输入 / 输出），Pro `0.15 / 4.5 / 13.5`。

## 已知限制

- 金额是**按官方单价与真实 token 用量估算**的展示值，不是账单；缓存写入按 `cacheWrite`（默认等于输入价）计。
- 峰谷判断按北京时间周一至周五 `9:00–12:00`、`14:00–18:00`，周末默认空闲，并按**本轮结束时间**取一个价；中国法定节假日需要自己填 `offPeakDates`，否则节假日会按高峰计价。
- 一轮里若实际用了多个模型，token 桶无法按模型拆分，按第一个模型统一计价并在金额前加 `≈`。
- 被中断、没有最终回复的轮次同样显示，文案用「本轮消耗」。
- 标签在操作行上方、不在会淡出的那一行里，所以历史回复也始终可见。
