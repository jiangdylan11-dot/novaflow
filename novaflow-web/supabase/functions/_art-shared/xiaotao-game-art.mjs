// GENERATED COPY - source: packages/shared/src/xiaotao-game-art.mjs
// Reference observations are documented in docs/xiaotao-game-art.md.
// These are optional visual choices, never task routing, tools or a second review.
const cases = [
  ['reels', /老虎机|老虎機|拉霸|转轴|卷轴符号|免费游戏|免费旋转|高奖符号|低奖符号|盘面|麻将胡了|奥林匹斯之门|\b(?:slots?|reels?|scatter|wild symbol|free spins?|mahjong ways|gates of olympus)\b|(?:wild|scatter)符号/i,
    '转轴盘面先分清符号身份和临时状态。高低奖可用轮廓复杂度、材质和明暗分档，普通符号别共享抢眼外框。若金色代表变身条件，就给它独占的标记。特殊符号去掉发光仍应可认，不臆造玩法。'],
  ['puzzle', /休闲游戏|三消|消消乐|合成游戏|消除游戏|棋子|棋盘|消除块|皇室比赛|皇家比赛|royal match|match[- ]?(?:3|three)|casual game/i,
    '棋盘上用题材里熟悉的物件做不同剪影，颜色接近也能配对。单枚棋子只画指定主体，隔壁棋子仅帮助推导外形，不写入画面。普通块统一体量和受光，特殊道具用形状或朝向提示作用。让缝隙连续，避免相邻高光连成网。'],
  ['reward', /倍率|倍数符号|中奖|派奖|大奖|连消|中奖线|中奖框|派奖线|消除特效|big win|jackpot|multiplier|tumble/i,
    '结算时让玩家能追踪触发物、数值和归属。倍率数字与装饰分层，连消时让落点先读清。局部亮起和全屏庆祝分级，亮峰避开金额和下一轮识别。'],
  ['impact', /特效|打击感|受击|命中|击中|爆点|起爆|法阵|范围指示|技能释放|粒子|拖尾|火焰动效|爆炸动效|\bvfx\b|impact effect|hit effect/i,
    '特效先读作用位置和方向。若有判定区，让亮边贴合实际范围。命中用集中的明暗或速度突变，余波比核心更疏更弱。背景动效让位给前景，避免全程发白。'],
  ['pose', /角色动画|动作动画|人物动画|游戏动画|骨骼动画|动作设计|待机|起手|蓄力|出招|攻击动作|动作僵|挥刀|挥剑|收招|重心|跑步动画|角色.{0,8}(?:动起来|动作|动效)|\b(?:spine|anticipation|idle animation|character animation)\b/i,
    '角色动作先看支撑脚、重心和发力方向。预备姿态拉开剪影，出手要及时，接触点用清晰主姿势，衣物和武器随惯性错开收势。循环时衔接速度和方向，别只回到原位。'],
  ['tile', /图标|棋子|技能图|道具图|装备图|转轴符号|符号图|盘面符号|小尺寸|\b(?:icons?|tiles?|symbols?)\b/i,
    '小图先读主体的外形和关键缺口，再读材质。若边框抢眼，先压低边缘高光或拉开主体与底色，保留识别点。成套统一视角、光源、视觉重量，靠大形而非仅换色区分。'],
  ['layout', /游戏\s*ui|活动弹窗|结算界面|奖励弹窗|礼包界面|游戏界面|游戏大厅|游戏海报|游戏宣传|游戏封面|游戏logo|brawl stars|荒野乱斗|游戏启动图|game (?:ui|logo|poster)/i,
    '先明确第一眼读到的标题、奖励或角色，再安排次要说明和操作。缩略图看标题与主形是否互抢。交互图保留文案伸缩、数字对齐和点击区，装饰别穿过文字。'],
  ['character', /游戏角色|角色立绘|英雄立绘|角色设计|角色原画|角色剪影|英雄联盟|league of legends|character design/i,
    '角色在实战视角靠主形、朝向和标志性装备辨认身份。把细节集中到身份或力量来源，关节与持物之间留出负形，换装后仍保留识别特征。']
];
const game = /游戏美术|商业美术|游戏资产|手游|游戏动效|游戏动画|游戏道具|游戏素材|游戏原画|游戏场景|game art/i;
const onlyUtility = /^(?:请|帮我|麻烦|先|只需|只要|只|直接|把|将|\s)*(?:打开|切换|下载|导出|上传|删除|重命名|保存|查询|翻译|压缩|打包|安装|播放|暂停|export|download|open|translate)/i;
const audio = /配乐|音效|音频|音乐|配音|\b(?:sfx|music|audio)\b/i;
const visual = /绘制|画一|图标|图片|画面|成图|生成图|视觉|生图|美术|做.{0,4}(?:动画|视频|动效|特效)/;

export function gameArtDirection(brief,{stage='plan',focus='',hasImage=false}={}){
  const topic=String(brief||'').trim();
  if(!topic || onlyUtility.test(topic) || /^(?:你是 Foart|你是桃子|Client-reported tool result)/.test(topic) ||
    /(?:代码|编程|脚本报错|数据库|插槽|\b(?:css|html|vue|react|javascript)\b)/i.test(topic) ||
    (audio.test(topic)&&!visual.test(topic)))return '';
  if(/手机桌面|登录图标|桌面图标|工具栏|快捷方式|程序图标|报错|打不开|点不了|怎么导出|怎么安装|怎么打开/.test(topic))return '';
  const matches=cases.filter(([,pattern])=>pattern.test(topic));
  if(!matches.length&&!game.test(topic))return '';
  // A static illustration of a spell is different from animating its hit.
  const dynamic=/动效|动画|视频|节奏|时序|动作|特效|打击感|拖尾|animation|vfx/i.test(topic);
  const priority=dynamic?['reward','impact','pose','reels','puzzle']:['reels','puzzle','layout','tile','character'];
  const rank=([id,pattern])=>{
    const position=priority.indexOf(id);
    const byFocus=focus&&!pattern.test(focus)?priority.length+1:0;
    return byFocus+(position<0?priority.length:position);
  };
  const selected=matches.sort((a,b)=>rank(a)-rank(b)).slice(0,2);
  const instruction=stage==='feedback'
    ? (hasImage?'只针对反馈，用可见差异说明为什么影响识别或节奏，保留已认可部分。只提最有把握的一处改变，明确新时刻是建议，静帧不能证明精确时序。':'没有预览，只依据原要求和用户描述，别声称看见缺陷。')
    : stage==='brief'?'只把适用的视觉关系融入原要求，局部改图限制在指定区域。不要输出评语、案例或新增元素。'
    :'根据用途挑选最有影响的做法。将“高级、爽、大厂感”落实为具体形状、光色或动作关系，别堆风格词。';
  const scope=stage==='feedback'||stage==='chat'?'':'区分交付主体和比较对象。只用于参照的邻居、竞品、其他状态不写进出图提示词，只写目标本身的明确特征。';
  return ['【商业美术】先判断玩家在什么场景、什么尺寸下先看见什么。用户指定的内容优先，以下仅供取舍，忽略无关建议，不照搬产品。',...selected.map(row=>row[2]),scope+instruction].join('\n');
}

// Use only the goal and correction from the renderer's review envelope. Examples,
// tool receipts and instructions elsewhere in that envelope are not project evidence.
export function chatGameArt(message,hasImage){
  if(!/^你是 Foart (?:的桃子。对照两张成图|里的助手桃子，正在帮用户做)/.test(message)){
    return gameArtDirection(message,{stage:'chat',hasImage});
  }
  const goal=message.match(/^(?:原要求（仅作背景）|【上一个任务】[^\n]*?当时的要求：)([^\n]*)/m)?.[1]?.split('，成品：')[0]||'';
  const focus=message.match(/^(?:用户反馈 |【用户对刚做好的成品说】|【用户的回复】)([^\n]*)/m)?.[1]||'';
  return gameArtDirection([goal,focus].filter(Boolean).join('\n'),{stage:'feedback',focus,hasImage});
}
