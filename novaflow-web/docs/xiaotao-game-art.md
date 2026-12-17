# 桃子的商业游戏美术案例与验收

案例用于提取视觉判断方法。具体玩法、风格、资产数量、配色和保留项以本次委托为准。运行时只选取简短的设计经验，产品名、链接和公开案例图片都不随经验发送。

| 设计问题 | 公开资料与观察 | 在 Foart 里如何迁移 |
| --- | --- | --- |
| 同色棋子怎样分开 | [Dream Games 的 Royal Match](https://www.dreamgames.com/games/royal-match) 把城堡题材物件和功能性道具分开表现 | 对照相邻棋子看大形和留空。要求画一枚绿色梨子、邻居是绿色礼盒时，只交付梨子，强调上窄下宽和果柄。 |
| 金色要不要加 | [PG Soft 的 Mahjong Ways 2 规则](https://www.pgsoft.com/uploads/Games/Pdf/Mahjong_Ways_2_Gameinformation_EN.pdf#page=6) 中，满足消除条件的镀金牌会转为百搭符号 | 先弄清项目中金色表达的是材质、档位还是临时状态。没有给定规则时不能套用变身玩法。 |
| 结算动效要突出什么 | [Pragmatic Play 的 Gates of Olympus](https://www.pragmaticplay.com/en/games/gates-of-olympus/) 把连消、特殊符号与倍率结算关联起来 | 让玩家能追踪触发符号、倍率和结算归属。高亮、飞行和落点反馈都要避让数字。 |
| 角色和技能能否读懂 | Riot 讨论了[轮廓、视觉层级与命中范围](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/)及[特效改版](https://www.leagueoflegends.com/en-us/news/dev/dev-behind-the-scenes-of-vfx-updates/) | 先读出角色身份、技能方向和作用位置。没有命中数据时，取样中的亮峰只能用来建议发力位置。 |
| 动作有力度又跟手 | Spine 的[预备动作案例](https://en.esotericsoftware.com/blog/Anticipation-Animating-with-Spine-7)与[动画制作指南](https://us.esotericsoftware.com/spine-animating)讨论主姿势、预备与时机 | 从支撑、重心、接触和跟随中选与反馈有关的部分。不要给所有动作套同一套帧数。 |
| 缩略后怎样保留识别 | [Supercell 的 Brawl Stars 标志调整](https://supercell.com/brawlstars/en/blog/news/brawl-stars-logo-is-changing/)涉及标题视觉重点 | 游戏封面和活动弹窗按实际用途安排标题、角色、奖励与操作的主次，不照搬已有标志。 |

## 适用边界

- 规划、聊天和绘画优化共用 `packages/shared/src/xiaotao-game-art.mjs`。每轮最多选两项。选择经验不授予工具权限，不能改变模型、交付数或原生局部改图约束。
- 用户反馈已交付的小图看不清时优先对照真实两版或同组参考。缺少对照且适合缩小观察时，才在本轮视觉请求内附模拟图。未指定显示尺寸时仅对近方形小图按长边 64 像素模拟。3×3 重复排列用于看边框和缝隙，无法判断不同符号在真实界面中的区分度。
- 视频反馈沿用 12 个取样点。特效和明暗问题在取样图中排除时间标签和分隔线，以 (54R + 183G + 19B) / 256 ≥ 160 估算亮部面积占比。数值只反映画面亮部，不等于实际亮度、火焰总面积、判定范围或命中时刻。观察序号映射回实际取样秒数。取样间变化、逐帧流畅度和音画同步仍需原片核实。
- 开发回归可在 novaflow-web 下运行 `node --test tests/xiaotao-game-art.test.mjs`。测试不调用外部推理服务。实测应另外记录所选模型、输入、收到的原始方案和校验结果，区分方案、成品与上线验收。
