import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
require('../renderer/ui-design-theme-switch.js');
const api = globalThis.FoartUiThemeSwitch;

test('prompt locks layout and text, names the theme and its description', () => {
  const prompt = api.buildPrompt({ theme: { name: '埃及神话', description: '黄金与青金石' }, keepLayout: true });
  assert.match(prompt, /"埃及神话": 黄金与青金石/);
  assert.match(prompt, /Layout lock/);
  assert.match(prompt, /reproduce every readable word and number exactly/);
  assert.doesNotMatch(prompt, /Image 2/);
});

test('later screens of a theme follow the first finished one; user note and text choice reach the prompt', () => {
  const prompt = api.buildPrompt({ theme: { name: '糖果乐园' }, keepLayout: true, anchored: true, keepText: false, note: '人物换成女性' });
  assert.match(prompt, /Image 2 is a finished screen from this same "糖果乐园" set/);
  assert.match(prompt, /titles and decorative words may be rewritten/);
  assert.match(prompt, /人物换成女性/);
});

test('a theme without a name is refused', () => {
  assert.throws(() => api.buildPrompt({ theme: { name: ' ' } }), /请选择主题/);
});

test('output keeps the screen aspect ratio: 2K long edge, 1536 for a layout-locked local run, multiples of 16', () => {
  assert.deepEqual(api.outputSize('gpt', 1512, 3276), { width: 944, height: 2048 });
  assert.equal(api.outputSize('local', 1920, 1080).width, 2048);
  const local = api.outputSize('local', 1920, 1080, true);
  assert.equal(local.width, 1536);
  assert.equal(local.height % 16, 0);
});

test('default library is a starting set of named themes with descriptions', () => {
  assert.ok(api.DEFAULT_THEMES.length >= 10);
  for (const theme of api.DEFAULT_THEMES) assert.ok(theme.name && theme.description);
});

test('local engine gets Chinese wording that counts every person and symbol out', () => {
  const prompt = api.buildPrompt({ theme: { name: '东方仙侠' }, keepLayout: true, provider: 'local', anchored: true });
  assert.match(prompt, /^把图1这张游戏界面整体换成「东方仙侠」主题/);
  assert.match(prompt, /一个人物都不能保留原来的衣服/);
  assert.match(prompt, /一个符号都不能保留原来的造型/);
  assert.match(prompt, /图2是同一套「东方仙侠」主题已完成的界面/);
});

test('default is a redesign from the screen function list, never from the picture', () => {
  const inventory = '符号盘：5列4行\n底部按钮：“菜单”、旋转按钮（图标，无文字）';
  const local = api.buildPrompt({ theme: { name: '埃及神话' }, provider: 'local', inventory });
  assert.match(local, /^为「埃及神话」主题从零设计一张全新的游戏界面/);
  assert.match(local, /符号盘：5列4行/);
  assert.match(local, /区域名、说明和括号里的注释不要写进画面/);
  assert.doesNotMatch(local, /图1/);
  const anchored = api.buildPrompt({ theme: { name: '埃及神话' }, provider: 'local', inventory, anchored: true });
  assert.match(anchored, /图1是同一套「埃及神话」主题已完成的另一张界面/);
  const online = api.buildPrompt({ theme: { name: '埃及神话' }, inventory });
  assert.match(online, /Design a completely new game UI screen from zero/);
  assert.doesNotMatch(online, /Layout lock/);
  assert.throws(() => api.buildPrompt({ theme: { name: '埃及神话' } }), /缺少界面功能清单/);
});

test('server reads a screen into a Chinese function list (ui-inventory)', async () => {
  const { inspectXiaotaoV3StyleReply, STYLE_OUTPUT_TOKENS } = await import('../packages/shared/src/xiaotao-style-framework-v3.mjs');
  assert.equal(STYLE_OUTPUT_TOKENS['ui-inventory'], 700);
  const { inventory } = inspectXiaotaoV3StyleReply({ kind: 'ui-inventory', reply: '界面类型：竖屏老虎机\n\n符号盘：横向每行5个、纵向共4行' });
  assert.equal(inventory, '界面类型：竖屏老虎机\n符号盘：横向每行5个、纵向共4行');
  assert.throws(() => inspectXiaotaoV3StyleReply({ kind: 'ui-inventory', reply: 'slot machine, 5x4' }));
});

test('layout sketch plan reads bands, grid and button rows from the function list', () => {
  const plan = api.sketchPlan('符号盘（约占屏幕高度40%）：横向每行5个、纵向共4行\n角色区（约占35%）：3个角色\n底部按钮栏（约占12%）：从左到右为“菜单”、“极速”、旋转按钮（图标，无文字，最大，居中）、“自动”、“声音”');
  assert.deepEqual(plan.map(b => [b.kind, b.cols, b.rows]), [['grid', 5, 4], ['cast', 0, 1], ['row', 5, 1]]);
  assert.equal(api.sketchPlan('界面类型：竖屏'), null);
  const sketched = api.buildPrompt({ theme: { name: '糖果乐园' }, provider: 'local', inventory: '符号盘：5', sketched: true, anchored: true });
  assert.match(sketched, /图1是灰色布局草图/);
  assert.match(sketched, /图2是同一套「糖果乐园」主题已完成的另一张界面/);
});

test('layout blocks for 布局编辑 stay inside the canvas and name every cell and button', () => {
  const plan = api.sketchPlan('符号盘（约占屏幕高度40%）：横向每行5个、纵向共4行\n角色区（约占35%）：3个角色\n底部按钮栏（约占12%）：从左到右为“菜单”、“极速”、旋转按钮（图标，无文字）、“自动”、“声音”');
  const blocks = api.sketchBlocks(plan, 704, 1536);
  assert.equal(blocks.length, 26);
  for (const b of blocks) assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= 704 && b.y + b.height <= 1536 && b.name && Number.isInteger(b.width));
  assert.match(blocks.at(-1).purpose, /“声音”$/);
});

test('read boxes place layout blocks where the regions are on the source', () => {
  const plan = api.sketchPlan('符号盘［2,1,96,40］：横向每行5个、纵向共4行\n角色区［0,42,100,34］：3个角色\n底部按钮栏［1,88,98,11］：从左到右为“菜单”、“极速”、旋转按钮（图标，无文字）、“自动”、“声音”');
  const blocks = api.sketchBlocks(plan, 1000, 2000);
  const cast = blocks.find(b => b.name === '角色区');
  assert.deepEqual([cast.x, cast.y, cast.width, cast.height], [0, 840, 1000, 680]);
  assert.equal(blocks.filter(b => b.name.startsWith('符号格')).length, 20);
});

test('多种排版: each arrangement names its composition; a screen without a grid gets no grid wording', () => {
  assert.equal(api.ARRANGEMENTS.length, 3);
  const lobby = '玩家信息［1,1,22,12］：昵称“星海旅人”\n左侧活动入口［1,17,8,58］：从上到下“签到”“首充”\n角色区［35,12,30,88］：1个主角全身立绘';
  const prompt = api.buildPrompt({ theme: { name: '赛博朋克' }, provider: 'local', inventory: lobby, arrangement: api.ARRANGEMENTS[0] });
  assert.match(prompt, /排版方式：主角色大幅立于画面一侧/);
  assert.match(prompt, /不要出现清单之外的格子/);
  assert.doesNotMatch(prompt, /符号/);
  const plan = api.sketchPlan(lobby);
  assert.deepEqual(plan.map(b => [b.kind, b.rows]), [['bar', 1], ['column', 2], ['cast', 1]]);
});

test('read-outs tagged 【显示】 become display blocks, never buttons', () => {
  const plan = api.sketchPlan('角色区［0,40,100,40］：3个角色\n投注栏［2,83,96,4］：从左到右为【显示】余额“¥1000”、【按钮】减号“−”、【显示】下注额“¥1000”');
  const purposes = api.sketchBlocks(plan, 704, 1536).map(b => b.purpose).slice(1);
  assert.deepEqual(purposes, ['投注栏从左到右第 1 个：余额“¥1000”（显示框，不是按钮）', '投注栏从左到右第 2 个：减号“−”', '投注栏从左到右第 3 个：下注额“¥1000”（显示框，不是按钮）']);
  assert.match(api.buildPrompt({ theme: { name: '埃及神话' }, provider: 'local', inventory: '投注栏：【显示】“¥1000”' }), /标【显示】的信息条、数值框、公告栏画成嵌在面板里的扁平显示区/);
});

test('theme lines are the user\'s own words: one theme per line, first clause names it', () => {
  const lines = api.themeLines('北欧神话，冰雪蓝金，角色换成维京战士\n\n赛博朋克霓虹夜景\n蒸汽朋克：黄铜齿轮和飞艇；埃及神话');
  assert.deepEqual(lines, [
    { name: '北欧神话', description: '冰雪蓝金，角色换成维京战士' },
    { name: '赛博朋克霓虹夜景', description: '' },
    { name: '蒸汽朋克', description: '黄铜齿轮和飞艇' },
    { name: '埃及神话', description: '' },
  ]);
  assert.deepEqual(api.themeLines('   '), []);
  assert.equal(api.themeLines('一个很长很长没有标点的主题描述文字一直写到超过四十个字的长度还在继续写下去直到结束').length, 1);
  assert.equal(api.buildPrompt({ theme: lines[0], keepLayout: true, provider: 'local' }).includes('「北欧神话」主题：冰雪蓝金，角色换成维京战士'), true);
  // The left panel is gone: the module only serves 小桃 and the prompt/batch helpers.
  assert.equal(typeof api.mount, 'undefined');
});

test('a sketched redesign carries no percent boxes into the prompt, and one row of cells is drawn as one row', () => {
  const inventory = '标题横幅：“胜利”［30,6,40,16］【显示】\n奖励面板：横向每行5个、纵向共1行的物品格［14,20,70,62］【显示】\n按钮：“确定”［52,80,16,10］【按钮】';
  const sketched = api.buildPrompt({ theme: { name: '海盗' }, provider: 'local', inventory, sketched: true });
  assert.doesNotMatch(sketched, /［|\d+\s*[,，]\s*\d+\s*[,，]\s*\d+/, 'the picture model wrote the boxes into the picture');
  assert.match(sketched, /各区域的位置和大小按图1草图里的区块/);
  assert.match(sketched, /标题横幅：“胜利”【显示】/);
  assert.match(api.buildPrompt({ theme: { name: '海盗' }, provider: 'local', inventory }), /［30,6,40,16］/, 'without a sketch the boxes are the positions');
  const cells = api.sketchBlocks(api.sketchPlan(inventory), 1280, 720).filter(block => /^奖励面板/.test(block.name));
  assert.equal(cells.length, 5);
  for (const cell of cells) assert.ok(cell.height <= cell.width * 1.36 && cell.width <= cell.height * 1.36, `${cell.width}x${cell.height} is a strip, not a cell`);
  assert.ok(new Set(cells.map(cell => cell.y)).size === 1 && cells[0].y > 720 * 0.2, 'the row sits inside its region');
});

test('a manual re-theme names the theme it finds in the sentence and keeps the rich finish', () => {
  for (const [sentence, name] of [['把这个界面换成海盗主题', '海盗'], ['根据 图片的排版布局，重新制作一个以12生肖为主题的老虎机', '12生肖'], ['<image1>的界面布局，用<image2>的画风，做一个海盗主题的背包界面', '海盗'], ['参考布局，换成迪士尼风格，白雪公主主题的老虎机', '白雪公主'], ['整个界面重新设计成国风', '']]) assert.equal(api.themeFromRequest(sentence), name, sentence);
  const prompt = api.reskinFromRequest({ request: '把这个界面换成海盗主题' });
  assert.match(prompt, /轮廓造型按「海盗」主题重画/);assert.match(prompt, /原图没有的格子、网格、物品栏和功能一律不添加/);
  assert.match(prompt, /美感：整屏像一张精修过的商业宣传图/);assert.doesNotMatch(prompt, /装饰克制/);
  assert.match(api.reskinFromRequest({ request: '整个界面重新设计成国风' }), /用户要求的新主题/);
});

test('the sketch reads the online model\'s own box form: [x1,y1,x2,y2] on a 0-1000 scale (live 2.0.502)', () => {
  // The answer 豆包 gave for a reward panel on the live site, word for word.
  const live = '这是一张横屏游戏胜利结算界面。\n顶部标题横幅[316,39,681,261]：【显示】胜利标题，文字为“胜利”。\n奖励展示区[160,171,834,768]：从左到右为【显示】宝箱图标，右下角标注数字“6”、【显示】紫色药水图标，右下角标注数字“6”、【显示】宝剑图标，右下角标注数字“3”、【显示】蓝色宝石图标，右下角标注数字“3”、【显示】卷轴图标，右下角标注数字“2”。\n底部操作按钮区[316,797,681,887]：从左到右为【按钮】再来一次按钮，文字为“再来一次”、【按钮】确定按钮，文字为“确定”。\n右侧引导角色[796,431,969,911]：【显示】Q版小女巫立绘（人物头像符号），无文字。';
  const plan = api.sketchPlan(live);
  assert.ok(plan, 'no plan means no layout sketch: the screen was redrawn with its layout lost');
  assert.deepEqual(plan.map(band => band.box), [[32, 4, 37, 22], [16, 17, 67, 60], [32, 80, 37, 9], [80, 43, 17, 48]]);
  assert.deepEqual(plan.map(band => band.kind), ['bar', 'row', 'row', 'cast']);
  assert.equal(plan[1].cols, 5);assert.equal(plan[2].cols, 2);
  const blocks = api.sketchBlocks(plan, 1280, 720);
  assert.equal(blocks.filter(block => /^奖励展示区/.test(block.name)).length, 5);
  assert.doesNotMatch(api.buildPrompt({ theme: { name: '冰雪' }, provider: 'local', inventory: live, sketched: true }), /\[\d|\d{2,4}\s*,\s*\d{2,4}/);
  // the percent form asked for keeps working
  assert.deepEqual(api.sketchPlan('标题［30,6,40,16］【显示】\n按钮：“确定”［52,80,16,10］【按钮】').map(band => band.box), [[30, 6, 40, 16], [52, 80, 16, 10]]);
});

test('a sketched redesign says each count out loud, so one row is not drawn as two', () => {
  const live = '这是一张横屏游戏胜利结算界面。\n顶部标题横幅[316,39,681,261]：【显示】胜利标题，文字为“胜利”。\n奖励展示区[160,171,834,768]：从左到右为【显示】宝箱图标，右下角标注数字“6”、【显示】紫色药水图标，右下角标注数字“6”、【显示】宝剑图标，右下角标注数字“3”、【显示】蓝色宝石图标，右下角标注数字“3”、【显示】卷轴图标，右下角标注数字“2”。\n底部操作按钮区[316,797,681,887]：从左到右为【按钮】再来一次按钮，文字为“再来一次”、【按钮】确定按钮，文字为“确定”。\n右侧引导角色[796,431,969,911]：【显示】Q版小女巫立绘（人物头像符号），无文字。';
  const prompt = api.buildPrompt({ theme: { name: '冰雪' }, provider: 'local', inventory: live, sketched: true });
  assert.match(prompt, /奖励展示区一共只有 5 个、只排成 1 行；底部操作按钮区一共只有 2 个、只排成 1 行。不能多画一行/);
  assert.doesNotMatch(api.buildPrompt({ theme: { name: '冰雪' }, provider: 'local', inventory: live }), /数量必须和清单一致/, 'only with the sketch');
  const grid = api.buildPrompt({ theme: { name: '冰雪' }, provider: 'local', sketched: true, inventory: '标题［30,6,40,10］【显示】\n符号盘［10,20,80,60］：横向每行5个、纵向共3行' });
  assert.match(grid, /符号盘每行 5 个、共 3 行/);
});

test('桃子 never supplies the function list: it is sent no picture, the software reads the screen (live 2.0.503)', async () => {
  const { readFileSync } = await import('node:fs');
  const tools = readFileSync(new URL('../renderer/xiaotao-foart-tools.js', import.meta.url), 'utf8');
  assert.doesNotMatch(tools, /op\.inventory(?!\s+is never used)/, 'an invented list drew a website for a reward screen');
  assert.match(tools, /\.includes\(op\.layout\)\?op\.layout:'follow'/);
  assert.match(tools, /themeLines\(op\.theme,\{prose:true\}\)/);
  const contract = readFileSync(new URL('../packages/shared/src/foart-tool-plan.mjs', import.meta.url), 'utf8');
  assert.match(contract, /You are sent no picture: never describe, list or guess what is on the screen/);
  assert.doesNotMatch(contract, /inventory\?|with inventory written/);
});

test('a theme sentence from 桃子 is one theme: its semicolons are punctuation; 主题 is not said twice', () => {
  const one = api.themeLines('冰雪主题：冷白、冰蓝与淡青配色，面板为半透明磨砂冰面；加入雪花、冰晶等装饰，整体清透。', { prose: true });
  assert.equal(one.length, 1, 'live 2.0.503 drew a second picture named 加入雪花');
  assert.equal(one[0].name, '冰雪');assert.match(one[0].description, /磨砂冰面，加入雪花/);
  assert.deepEqual(api.themeLines('海盗；赛博朋克', { prose: true }).map(theme => theme.name), ['海盗', '赛博朋克'], 'bare names are still a list');
  assert.deepEqual(api.themeLines('海盗；赛博朋克').map(theme => theme.name), ['海盗', '赛博朋克']);
});

test('words before the first tagged item are not an item ("从左到右排列5个奖励格，依次为【显示】…")', () => {
  const live = '这是横屏游戏胜利结算界面。\n顶部标题区［316,40,682,260］：【显示】金色飘带形横幅，中央显示文字“胜利”。\n奖励展示区［160,170,836,765］：黑色圆角金边面板，内部从左到右排列5个奖励格，依次为【显示】宝箱图标配数字“6”、【显示】紫色药水瓶图标配数字“6”、【显示】银色长剑图标配数字“3”、【显示】蓝色菱形宝石图标配数字“3”、【显示】卷轴图标配数字“2”。\n底部操作按钮区［316,795,682,885］：从左到右为【按钮】蓝色圆角按钮，文字“再来一次”、【按钮】黄色圆角按钮，文字“确定”。';
  const plan = api.sketchPlan(live);
  assert.equal(plan[1].cols, 5);assert.equal(plan[2].cols, 2);
  assert.match(api.buildPrompt({ theme: { name: '冰雪' }, provider: 'local', inventory: live, sketched: true }), /奖励展示区一共只有 5 个、只排成 1 行/);
});

test('the reader also answers on one line with [x,y,w,h] on 0-1000: still one region per band (live 2.0.503)', () => {
  // Word for word: without a plan there was no sketch and the screen came out as six rows of cells.
  const live = '这是一张横版游戏胜利结算界面。胜利标题栏[306,25,400,230]：【显示】胜利文字“胜利”。奖励展示区[148,305,700,325]：从左到右为【显示】宝箱图标搭配数量“6”、【显示】紫色药水瓶图标搭配数量“6”、【显示】短剑图标搭配数量“3”、【显示】蓝色钻石图标搭配数量“3”、【显示】卷轴图标搭配数量“2”。角色展示区[805,340,190,945]：1个Q版女性角色立绘，占右侧约19%宽度、95%高度。操作按钮区[290,785,410,145]：从左到右为【按钮】再来一次按钮，文字“再来一次”、【按钮】确定按钮，文字“确定”。';
  const plan = api.sketchPlan(live);
  assert.ok(plan, 'no plan, no sketch');
  assert.deepEqual(plan.map(band => band.kind), ['bar', 'row', 'cast', 'row']);
  assert.deepEqual(plan.map(band => band.box), [[31, 3, 40, 23], [15, 31, 70, 33], [81, 34, 19, 66], [29, 79, 41, 15]]);
  assert.equal(plan[1].cols, 5);assert.equal(plan[3].cols, 2);
});

test('a one-row grid is counted like a row; 桃子 never themes its own fresh result again (live 2.0.504)', async () => {
  const prompt = api.buildPrompt({ theme: { name: '赛博朋克' }, provider: 'local', sketched: true, inventory: '标题［20,0,58,28］：【显示】“胜利”\n奖励物品展示区［14,30,69,37］：横向每行5个、纵向共1行、共5格，从左到右为【显示】宝箱“6”、【显示】药水“6”、【显示】短剑“3”、【显示】钻石“3”、【显示】卷轴“2”' });
  assert.match(prompt, /奖励物品展示区一共只有 5 个、只排成 1 行/, 'said as "每行 5 个、共 1 行" it was drawn as three rows');
  const { readFileSync } = await import('node:fs');
  const tools = readFileSync(new URL('../renderer/xiaotao-foart-tools.js', import.meta.url), 'utf8');
  assert.match(tools, /sourceIds\.every\(id=>themed\.get\(id\)===themedKey\)\)return \{action:op\.action,phase:'completed'/);
  assert.match(tools, /for\(const item of outputs\)themed\.set\(String\(item\.id\),themedKey\)/);
});

test('a sketched redesign drops the old look from the list: colours, shapes and the old character (live 2.0.504)', () => {
  // The read live gave for the reward screen, word for word; the 海盗 redesign drawn from it kept the gold
  // ribbon, the blue and yellow buttons and the witch.
  const live = '横屏游戏胜利结算弹窗界面\n胜利标题栏[315,38,664,260]：【显示】金色飘带横幅，居中显示文字“胜利”，顶部和底部各镶嵌1颗蓝色菱形宝石。\n奖励展示面板[162,170,835,768]：深色圆角金边面板，横向排列5个奖励槽位，从左到右依次为【显示】宝箱图标右下角标注数字“6”、【显示】紫色药水图标右下角标注数字“6”、【显示】长剑图标右下角标注数字“3”、【显示】蓝色宝石图标右下角标注数字“3”、【显示】卷轴图标右下角标注数字“2”。\n功能按钮区[316,795,678,887]：从左到右为【按钮】蓝色圆角按钮，文字“再来一次”、【按钮】黄色圆角按钮，文字“确定”。\n右侧角色立绘区[798,428,948,910]：【显示】Q版小魔女人物立绘，身着紫色法师套装，头戴紫色尖顶巫师帽，右手抬起比出1的手势。';
  const prompt = api.buildPrompt({ theme: { name: '海盗' }, provider: 'local', inventory: live, sketched: true });
  assert.doesNotMatch(prompt, /金色飘带|蓝色圆角按钮|黄色圆角按钮|金边面板|镶嵌|小魔女|巫师帽|法师套装/);
  assert.match(prompt, /胜利标题栏：【显示】横幅，居中显示文字“胜利”/);
  assert.match(prompt, /【按钮】按钮，文字“再来一次”、【按钮】按钮，文字“确定”/);
  assert.match(prompt, /右侧角色立绘区：1个角色立绘（按「海盗」主题重新设计的全新人物）/);
  assert.match(prompt, /【显示】紫色药水图标右下角标注数字“6”/, 'an icon keeps its colour: a purple potion is that item');
  for (const quoted of ['“胜利”', '“6”', '“3”', '“2”', '“再来一次”', '“确定”']) assert.ok(prompt.includes(quoted), quoted);
  assert.match(prompt, /奖励展示面板一共只有 5 个、只排成 1 行/, 'the counts still come from the full read');
  assert.match(api.buildPrompt({ theme: { name: '海盗' }, provider: 'local', inventory: live }), /金色飘带横幅/, 'without a sketch the list is passed as read');
});

test('the screen is read twice and the quoted words must agree; a third read decides (live: "3" read as "8")', async () => {
  const good = '奖励区：从左到右为【显示】长剑图标“3”、【显示】宝石图标“3”\n按钮区：【按钮】“确定”';
  const reworded = '奖励：从左到右为【显示】剑“3”、【显示】钻石“3”\n按钮：【按钮】确定按钮，文字“确定”';
  const bad = good.replace(/“3”/g, '“8”');
  const run = async answers => { let calls = 0; const value = await api.readInventoryChecked({}, {}, async () => { const answer = answers[calls++]; if (answer instanceof Error) throw answer; return answer }); return { value, calls } };
  assert.deepEqual(await run([good, reworded]), { value: good, calls: 2 }, 'the same words in other wording agree');
  assert.deepEqual(await run([bad, good, reworded]), { value: good, calls: 3 }, 'the misread first answer loses');
  assert.deepEqual(await run([good, bad, reworded]), { value: good, calls: 3 });
  assert.deepEqual(await run([good, new Error('timeout')]), { value: good, calls: 2 }, 'a failed check never fails the run');
  assert.deepEqual(await run([new Error('provider-failed'), good, good]), { value: good, calls: 3 }, 'a read that timed out is tried once more');
  await assert.rejects(run([new Error('分析未完成'), new Error('分析未完成')]), /分析未完成/);
  let calls = 0;await assert.rejects(api.readInventoryChecked({}, { aborted: true }, async () => { calls++; throw new Error('stopped') }), /stopped/);assert.equal(calls, 1, 'a stopped run is not retried');
});

test('a list announced before it starts has no extra item; a layout this panel saved never outranks a fresh read (live 2.0.506)', async () => {
  // The read live 2.0.504 gave: counted as six items, saved as six blocks, drawn as six cells one release later.
  const live = '这是一张横屏的游戏胜利结算界面。\n胜利标题栏［316,42,672,261］：【显示】金色飘带造型的胜利标题，文字为“胜利”。\n奖励展示区［161,171,834,767］：从左到右依次为五个奖励图标，分别是宝箱图标下方标注数字“6”、紫色药水瓶图标下方标注数字“6”、铁剑图标下方标注数字“3”、蓝色钻石图标下方标注数字“3”、卷轴图标下方标注数字“2”。\n功能按钮区［316,795,672,887］：从左到右为【按钮】蓝色的“再来一次”按钮、【按钮】黄色的“确定”按钮。';
  const plan = api.sketchPlan(live);
  assert.equal(plan[1].cols, 5);assert.match(plan[1].items[0], /^宝箱图标/);
  assert.equal(api.sketchPlan('标题［30,6,40,16］【显示】\n按钮区［20,80,60,10］：从左到右为“取消”、“确定”').at(-1).cols, 2, 'two plain items stay two');
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../renderer/ui-design-theme-switch.js', import.meta.url), 'utf8');
  assert.match(source, /auto\.guide === fingerprint\(layout\.dataUrl\) && \(!ours \|\| plan\)\) layout = null/);
  assert.match(source, /auto\.blocks !== saved\.key \|\| \(ours && !plan\)/);
  const tools = readFileSync(new URL('../renderer/xiaotao-foart-tools.js', import.meta.url), 'utf8');
  assert.equal((tools.match(/action:op\.action,phase:'completed',plannerPrompt:true,provider:rt\.state\.provider/g) || []).length, 2, 'a finished theme run ends the turn; the planner kept ordering it again');
});

test('wishes that name new icon objects are not passed to the picture model (five icons came back as six, live 2.0.506)', () => {
  const inventory = '标题［30,6,40,16］：【显示】“胜利”\n奖励区［16,30,68,30］：从左到右为【显示】宝箱图标“6”、【显示】药水图标“6”\n按钮区［30,80,40,10］：【按钮】“确定”';
  const note = '深海蓝与旧木色配色，面板为旧羊皮纸与黄铜铆钉，图标改为船舵、宝箱、罗盘、弯刀、金币等海盗元素，文字保持原有内容不变。';
  const follow = api.buildPrompt({ theme: { name: '海盗', description: '旧木与黄铜，图标是锚和骷髅，角色是海盗船长' }, provider: 'local', inventory, sketched: true, note });
  assert.doesNotMatch(follow, /船舵|罗盘|金币|锚和骷髅/);
  assert.match(follow, /用户补充要求：深海蓝与旧木色配色，面板为旧羊皮纸与黄铜铆钉，文字保持原有内容不变。/);
  assert.match(follow, /旧木与黄铜，角色是海盗船长/);
  assert.match(follow, /【显示】宝箱图标“6”/, 'the icons the screen has stay in the list');
  const reskin = api.buildPrompt({ theme: { name: '海盗' }, provider: 'local', keepLayout: true, note });
  assert.doesNotMatch(reskin, /船舵|罗盘/);assert.match(reskin, /用户补充要求：深海蓝/);
  assert.doesNotMatch(api.buildPrompt({ theme: { name: '海盗' }, provider: 'local', keepLayout: true, note: '图标换成金币' }), /用户补充要求/);
});

test('a board of one row is a row: no symbol-board wording, one row of blocks (live 2.0.508 drew three rows)', () => {
  // The read live 2.0.508 gave, word for word.
  const live = '这是一张横版游戏结算界面。\n胜利标题栏［225,10,775,280］：【显示】胜利文字“胜利”。\n奖励展示区［130,308,848,650］：横向每行5个、纵向共1行、共5格，从左到右依次为宝箱图标配数字“6”、紫色药水瓶图标配数字“6”、短剑图标配数字“3”、蓝色钻石图标配数字“3”、卷轴图标配数字“2”。\n底部操作按钮区［285,758,698,905］：从左到右为【按钮】再来一次“再来一次”、【按钮】确定“确定”。\n角色展示区［805,360,999,960］：1个Q版小巫师人物形象。';
  const plan = api.sketchPlan(live);
  assert.deepEqual(plan.map(band => band.kind), ['bar', 'row', 'row', 'cast']);
  assert.equal(plan[1].cols, 5);assert.match(plan[1].items[0], /^宝箱图标/);
  const prompt = api.buildPrompt({ theme: { name: '赛博朋克' }, provider: 'local', inventory: live, sketched: true });
  assert.doesNotMatch(prompt, /横向每行|纵向共|网格严格|网格装进/);
  assert.match(prompt, /奖励展示区：一排5个，从左到右依次为宝箱图标配数字“6”/);
  assert.match(prompt, /奖励展示区一共只有 5 个、只排成 1 行/);
  // a real board keeps its wording, and a one-row board without a list still gets its cells
  assert.match(api.buildPrompt({ theme: { name: '冰雪' }, provider: 'local', sketched: true, inventory: '标题［30,6,40,10］【显示】\n符号盘［10,20,80,60］：横向每行5个、纵向共3行' }), /网格严格按清单/);
  const bare = api.sketchPlan('标题［30,6,40,10］【显示】\n道具栏［10,40,80,20］：横向每行4个、纵向共1行');
  assert.equal(bare[1].kind, 'row');assert.equal(api.sketchBlocks(bare, 1280, 720).filter(block => /^道具栏/.test(block.name)).length, 4);
});

test('read as one long line, the character still becomes a new one for the theme (live 2.0.508 drew the witch again)', () => {
  const live = '横版游戏胜利结算界面。胜利横幅[300,20,400,230]：【显示】金色飘带横幅，居中显示粗体文字“胜利”。奖励区[150,300,700,330]：从左到右依次为【显示】宝箱图标配白色数字“6”、【显示】紫色药水瓶图标配白色数字“6”。操作按钮区[290,785,410,145]：从左到右为【按钮】蓝色按钮，文字为“再来一次”、【按钮】黄色按钮，文字为“确定”。角色展示区[805,340,190,640]：1名Q版魔法师人物立绘，占界面右侧约15%宽度，人物身着法师套装、头戴巫师帽，呈站立姿态。';
  const prompt = api.buildPrompt({ theme: { name: '海盗' }, provider: 'local', inventory: live, sketched: true });
  assert.doesNotMatch(prompt, /魔法师|法师套装|巫师帽|金色飘带|蓝色按钮/);
  assert.match(prompt, /角色展示区：1个角色立绘（按「海盗」主题重新设计的全新人物）/);
  assert.match(prompt, /\n胜利横幅：【显示】横幅，居中显示粗体文字“胜利”。\n奖励区：/, 'one region per line');
});

test('a wish listing decorative objects ("点缀船锚、骷髅、金币与藏宝图元素") is not passed on either (live 2.0.512 drew them as a second icon row)', () => {
  const note = '深棕旧木甲板与暗蓝海浪背景，面板为磨损皮革与古铜铆钉，点缀船锚、骷髅、金币与藏宝图元素，整体保持原界面布局与文字不变';
  const reskin = api.buildPrompt({ theme: { name: '海盗' }, provider: 'local', keepLayout: true, note });
  assert.doesNotMatch(reskin, /船锚|骷髅|藏宝图/);
  assert.match(reskin, /用户补充要求：深棕旧木甲板与暗蓝海浪背景，面板为磨损皮革与古铜铆钉，整体保持原界面布局与文字不变/);
});

test('a screen that could not be read is not drawn as 换皮: 桃子 says so and suggests another model (Dylan 2026-11-30)', async () => {
  const { readFileSync } = await import('node:fs');
  const tools = readFileSync(new URL('../renderer/xiaotao-foart-tools.js', import.meta.url), 'utf8');
  assert.doesNotMatch(tools, /outcome=await batch\(true\)/, 'the fallback picture added icon rows and kept the old character');
  assert.match(tools, /!outcome\.done&&layout!=='reskin'&&!signal\?\.aborted&&!outcome\.failed\)fail\('这次没能读出界面内容，所以没有出图。当前在线模型没读成，请在桃子顶部换一个模型后再发一次/);
});

test('the screen read gets 150 s from the online service, inside the 180 s the browser waits (evening reads took 60-85 s)', async () => {
  const { readFileSync } = await import('node:fs');
  for (const dir of ['../packages/shared/src/', '../supabase/functions/_art-shared/']) {
    const assembly = readFileSync(new URL(dir + 'companion-operation-v3-assembly.mjs', import.meta.url), 'utf8');
    assert.match(assembly, /SLOW_ONLINE_MODEL_TIMEOUT_MS=150000/);
    assert.match(assembly, /long===true\?LONG_ONLINE_MODEL_TIMEOUT_MS:slow===true\?SLOW_ONLINE_MODEL_TIMEOUT_MS:ONLINE_MODEL_TIMEOUT_MS/);
    assert.match(readFileSync(new URL(dir + 'xiaotao-operation-v3-chat.mjs', import.meta.url), 'utf8'), /intent\.kind==='ui-inventory'\?\{slow:true\}/);
  }
  const runtime = readFileSync(new URL('../renderer/novaflow-web-runtime.js', import.meta.url), 'utf8');
  assert.match(runtime, /\['ui-layers','rig-layers'\]\.includes\(kind\)\?300000:180000,abort\.signal\)/, 'the browser must outwait the service');
});

test('a read the hosting platform cut off (HTTP 546 at ~85 s, shown as 这次没有拿到在线结果) is tried once more too', async () => {
  // Live 2.0.515: the page turns the 546 into this text, readInventory throws it, and the next read went through.
  const good = '按钮区：【按钮】“确定”';
  let calls = 0;
  const value = await api.readInventoryChecked({}, {}, async () => { if (++calls === 1) throw new Error('这次没有拿到在线结果，可以再试一次。'); return good });
  assert.equal(value, good);assert.equal(calls, 3, 'one retry, then the usual second read');
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../renderer/ui-design-theme-switch.js', import.meta.url), 'utf8');
  assert.match(source, /if \(!s\?\.ok \|\| !text\(s\.inventory\)\) throw new Error\(|if \(!result\?\.ok \|\| !text\(result\.inventory\)\) throw new Error\(/, 'every failed read reaches the retry as a thrown error');
});

test('a slow read says so while it keeps reading, and suggests another model (Dylan 2026-12-01)', async () => {
  assert.equal(api.SLOW_READ_SECONDS, 40);
  assert.equal(api.slowReadNotice('正在读取界面 1/1', 45), '正在读取界面 1/1，已等 45 秒：当前模型读这张图比较慢，可以在桃子顶部换一个模型后重新发送；不换会继续读');
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../renderer/ui-design-theme-switch.js', import.meta.url), 'utf8');
  assert.match(source, /if \(waited >= SLOW_READ_SECONDS && !signal\.aborted\) onProgress\?\.\(slowReadNotice\(reading, waited\)\)\s*\n\s*\}, 5000\)/);
  assert.match(source, /finally \{ root\.clearInterval\?\.\(slow\) \}/, 'the notice stops with the read');
  assert.doesNotMatch(source, /slow[^\n]{0,80}abort\(/, 'the notice never stops the read');
});

test('the reader gets the screen at 640 on its long side as a JPEG; a small screen and an unreadable one go as they are', async () => {
  assert.equal(api.READ_EDGE, 640);
  const drawn = [];
  const documentRef = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ fillRect() {}, drawImage(image, x, y, w, h) { drawn.push([w, h]) } }), toDataURL: (type, quality) => `data:${type};base64,AAAA${quality}`.replace('.', '') }) };
  const sizes = { big: [1920, 1080], tall: [720, 1280], small: [600, 400] };
  const realImage = globalThis.Image;
  globalThis.Image = class { set src(value) { const size = sizes[value]; queueMicrotask(() => size ? (this.naturalWidth = size[0], this.naturalHeight = size[1], this.onload()) : this.onerror()) } };
  try {
    assert.match(await api.readPicture('big', documentRef), /^data:image\/jpeg;base64,/);
    assert.deepEqual(drawn.at(-1), [640, 360]);
    await api.readPicture('tall', documentRef);assert.deepEqual(drawn.at(-1), [360, 640]);
    assert.equal(await api.readPicture('small', documentRef), 'small', 'never enlarged, never re-encoded');
    assert.equal(await api.readPicture('broken', documentRef), 'broken');
  } finally { globalThis.Image = realImage }
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../renderer/ui-design-theme-switch.js', import.meta.url), 'utf8');
  assert.match(source, /purpose: 'ui-inventory', dataUrl: await readPicture\(screen\.dataUrl\),/);
  assert.equal((source.match(/readPicture\(/g) || []).length, 2, 'only the read is shrunk, never the picture that is drawn from');
});
