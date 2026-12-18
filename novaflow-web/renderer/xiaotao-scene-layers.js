// Layered direction. Each beat is located in the full reference, never in
// the crop of a previous beat. The input bitmap remains a preview layer only.
(function(root){
  'use strict';
  const names={scatter:'散落光屑',backlight:'柔和背光',sweep:'滑动引导',drift:'流动纹理'};
  const palette={gold:'#ffbd52',ice:'#74dfff',green:'#74edb6',purple:'#bf97ff',fire:'#ff8353'};
  const check=(v,msg)=>{if(!v)throw Error(msg);};
  const int=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
  const unit=t=>Math.min(1,Math.max(0,t));
  const smooth=t=>unit(t)**2*(3-2*unit(t));
  const fract=t=>t-Math.floor(t);
  const prompt=[
    '若任务涉及多个读点、先后节奏、保护主体的场景或连续表面，请改用区域方案，不必抠图或提亮。两种方案只返回一种。',
    '区域方案按观看顺序排1到3个独立读点，每个给出实图完整目标框 box=[左,上,右,下]，坐标是全图千分数0到1000。整组物件作一个读点。第一拍不能代替余下的读点。自然环境的流动只选最合适的一处连续材质，框要在该材质内。不选整幅背景，不选额外装饰。框宽不超过930高不超过600。保护元素不能出现在动作内。name 只填动作对象，其余说明写在 reason。按风格自己选工具。',
    '先判断产品希望传达的情绪，动作的形态和节奏也要体现这种情绪，不能只改亮度。scatter 是主体两侧短暂绽开的光屑，适合欢快、活跃、有庆祝感的时刻。backlight 是边缘渐起的柔和背光，适合安静克制的强调。sweep 是依次引导视线的光带。drift 是顺材质流动的细笔触。不同区域可以选不同工具。tone 选 gold ice fire green purple。strength 整数20到90。direction 按移动终点选择，向右 right，向左 left。duration 整数30至45帧。',
    '{"target":"总目标","reason":"简短美术判断","duration":整数,"layers":[{"name":"位置和内容","box":[整数,整数,整数,整数],"tool":"工具","tone":"色调","strength":整数,"direction":"方向"}]}'
  ].join('\n');
  function lockedSubjects(message){
    const words=[];
    for(const part of message.split(/[，,。！？；]/)){
      const match=part.match(/^(.*?)(?:都|也|全部)?(别动|不要动|不要改|不许动|保持不动|保持原样)/);
      if(match)for(const text of match[1].split(/、|与|和|以及/)){
        const item=text.trim();
        if(item.length>=2&&item.length<=12)words.push({item,interior:match[2]==='保持原样'});
      }
    }
    return words;
  }
  function protectedSubject(subject,item){
    if(subject.includes(item))return true;
    // A region named in the brief may contain a more specifically named
    // control in the plan. A request to leave the region alone includes it.
    return /^(?:全部|所有|整个)?(?:操作区|交互区|控件区|操作栏|操作面板|控件)$/.test(item)&&
      /按键|按钮|开关|控件|滑块|复选框|输入框|操作栏|交互区/.test(subject);
  }
  function parse(p,message){
    if(!p?.layers)return null;
    const str=(v,n)=>typeof v==='string'&&v.trim().length>0&&v.length<=n;
    const decimal=v=>typeof v==='string'&&/^(?:0|[1-9]\d{0,2}|1000)$/.test(v)?Number(v):v;
    check(str(p.target,40)&&str(p.reason,160)&&int(decimal(p.duration),30,45)&&Array.isArray(p.layers)&&
      p.layers.length>0&&p.layers.length<=3,'没有完整的区域与时序，未修改。');
    const locks=lockedSubjects(message),sequence=/先[^。]{1,45}再|先后|接下来|然后/.test(message);
    // Count only explicit transitions within the ordering request. Other
    // sentences can contain unrelated feedback, including "别再…".
    const ordered=message.split(/[。！？]/).find(s=>/先.*再|然后|接下来/.test(s))||'';
    const transitions=ordered.replace(/(?:不要|别|不用)再/g,'').match(/(?:随后|然后|接着|最后|接下来)再?|再(?!次|也)/g)||[];
    const three=/三(?:个读点|段|步)/.test(ordered)||transitions.length>=2;
    const required=three?3:sequence?2:1;
    const layers=[],seen=new Set();
    const avoidScatter=/(?:别|不要|不想|去掉|取消|不用|不能)[^，。！？]{0,12}(?:撒星|散光屑|飞散|星星|星屑|粒子)/.test(message);
    for(const item of p.layers){
      const a={...item,strength:decimal(item?.strength),box:Array.isArray(item?.box)?item.box.map(decimal):null};
      check(str(a?.name,40)&&str(a.tool,12)&&Object.hasOwn(names,a.tool)&&str(a.tone,10)&&Object.hasOwn(palette,a.tone)&&
        ['left','right'].includes(a.direction)&&int(a.strength,20,90)&&Array.isArray(a.box)&&a.box.length===4&&
        a.box.every(n=>int(n,0,1000)),'区域工具或位置无效，未执行。');
      // A description may mention a protected element as context. Compare
      // the subject, not the explanation. Do not drop a requested beat.
      const subject=a.name.split(/[，,。]/)[0].trim();
      const [l,t,r,b]=a.box;
      check(subject&&r-l>=25&&b-t>=12&&!seen.has(a.box.join(',')),'读点重合或边界不清楚。');
      seen.add(a.box.join(','));
      // An unchanged subject still allows an accent exclusively OUTSIDE
      // its box. A request to leave it alone excludes that subject entirely.
      const locked=locks.some(({item,interior})=>protectedSubject(subject,item)&&(!interior||a.tool==='drift'));
      const oversized=r-l>930||b-t>600;
      const extra=sequence&&layers.length>=required;
      if(locked||oversized||extra){
        check(!sequence||extra,'动作与保留区或边界冲突，没有落实后续读点，未交付。');
        continue;
      }
      layers.push({name:subject,box:a.box,tone:a.tone,strength:a.strength,direction:a.direction,
        tool:avoidScatter&&a.tool==='scatter'?'backlight':a.tool,avoidScatter});
    }
    check(layers.length,'候选动作与保留区或边界冲突，原图未改。');
    check(layers.length>=required,'没有落实后续读点，未交付。');
    const reduced=layers.length!==p.layers.length;
    const reason=reduced?'已略过多余或与保护要求冲突的动作。':p.reason;
    const stages=layers.map(a=>a.name+' · '+names[a.tool]).join(' → ');
    const decision='取舍　'+stages+'。'+reason;
    return {target:reduced?layers.map(a=>a.name).join('和').slice(0,40):p.target,duration:decimal(p.duration),layers,reason,choice:'layers',stages,decision};
  }
  // A summed edge map makes clearance checks cheap even for moving parts.
  // Test the complete swept footprint, including the texture fringe.
  function clearance(data,w,h){
    const stride=w+1,edges=new Uint32Array(stride*(h+1));
    const delta=Math.max(1,Math.round(Math.min(w,h)/350));
    for(let y=0;y<h;y++){
      let sum=0;
      for(let x=0;x<w;x++){
        const i=(y*w+x)*4,k=(y+1)*stride+x+1;
        let e=0;
        if(x>=delta&&x<w-delta&&y>=delta&&y<h-delta){
          for(let c=i;c<i+3;c++)e=Math.max(e,Math.abs(data[c+delta*4]-data[c-delta*4]),
            Math.abs(data[c+delta*4*w]-data[c-delta*4*w]));
        }
        if(e>32||data[i+3]<240)sum++;
        edges[k]=sum+edges[k-stride];
      }
    }
    return (x,y,dx,dy,limit=.006)=>{
      const l=Math.floor(x-dx),r=Math.ceil(x+dx),t=Math.floor(y-dy),b=Math.ceil(y+dy);
      if(l<0||t<0||r>w||b>h)return false;
      const busy=edges[b*stride+r]-edges[b*stride+l]-edges[t*stride+r]+edges[t*stride+l];
      return busy<=(r-l)*(b-t)*limit;
    };
  }
  function decide(zone,w,h,clear){
    const [l,t,r,b]=zone.box.map((v,i)=>Math.round(v*(i%2?h:w)/1000));
    const x=(l+r)/2,y=(t+b)/2,width=r-l,height=b-t;
    const u=Math.min(w,h),thick=Math.max(10,Math.round(u*.021));
    const sweep=()=>{
      // A protected surface should never get an opaque sweep through it.
      // Look along both edges; prefer the nearest unobstructed margin.
      for(let pad=thick;pad<=Math.max(height*.7,u*.085);pad+=Math.max(2,thick/3)){
        for(const cy of [b+pad,t-pad]){
          if(width>thick*4&&clear(x,cy,width*.48,thick*.79,.001)){
            return {tool:'sweep',x,y:cy,w:width*.95,h:thick*1.48,change:cy>y?'下沿留白':'上沿留白'};
          }
        }
      }
    };
    // A flattened reference has no z-order. Project soft spill onto a
    // neighbouring free strip, never across the subject's lettering.
    const backlight=()=>{
      for(const scale of [1,.78,.56]){
        const w=width*.8*scale,h=Math.min(height*.34,thick*3)*scale;
        if(w<36||h<10)continue;
        for(let gap=2;gap<=thick*2;gap+=4){
          for(const edge of [1,-1]){
            const cy=(edge>0?b:t)+edge*(gap+h/2);
            if(clear(x,cy,w/2+2,h/2+2,0))
              return {tool:'backlight',x,y:cy,w,h,edge,change:edge>0?'下沿留白':'上沿留白'};
          }
        }
      }
    };
    const scatter=()=>{
      if(zone.avoidScatter)return;
      const dx=Math.min(u*.076,width*.24),dy=Math.min(u*.064,height*.36);
      if(dx<13||dy<13)return;
      for(const f of [1,.76,.52])for(const shift of [0,-.24,.24,-.44,.44]){
        const cy=y+height*shift,half=dx*f;
        for(let p=half+5;p<=half+u*.09;p+=Math.max(2,u/130)){
          if(clear(l-p,cy,half+2,dy*f+2)&&clear(r+p,cy,half+2,dy*f+2))
            return {tool:'scatter',x,y:cy,w:width+2*p+2*half,h:2*dy*f,wing:2*half,change:'两侧留白'};
        }
      }
    };
    if(zone.tool==='drift'){
      // Surface motion must remain within the source material. It may be
      // tightened around a busy boundary, never relocated onto a neighbour.
      for(const f of [.69,.57,.45,.36]){
        if(width*f>=40&&height*f>=12&&clear(x,y,width*f/2,height*f/2,.027))
          return {tool:'drift',x,y,w:width*f,h:height*f,change:f<.69?'避开纹理边界':'表面内部'};
      }
      throw Error('原表面缺少安全的动态空间，未覆盖周边元素。');
    }
    const place=zone.tool==='backlight'?backlight()||sweep():
      zone.tool==='sweep'?sweep()||scatter()||backlight():scatter()||sweep()||backlight();
    check(place,'主体附近没有可用的留白，未覆盖画面。');
    return place;
  }
  function compose(p,w,h,clear){
    const zones=p.layers.map(a=>({...a,...decide(a,w,h,clear)}));
    const lo=(axis,len)=>Math.floor(Math.min(...zones.map(z=>z[axis]-z[len]/2)))-3;
    const hi=(axis,len)=>Math.ceil(Math.max(...zones.map(z=>z[axis]+z[len]/2)))+3;
    const left=lo('x','w'),top=lo('y','h');
    const size=Math.max(32,2*Math.ceil((hi('x','w')-left)/2)),frameHeight=Math.max(32,2*Math.ceil((hi('y','h')-top)/2));
    check(size<=1024&&frameHeight<=1024,'动作超出可导出画布，未交付。');
    const placement={width:w,height:h,size,frameHeight,span:size,left,top};
    const bones=[{name:'root'}],slots=[],pictures=[],attachments={},anim={bones:{},slots:{}};
    const n=p.duration,canvas=document.createElement('canvas');
    function texture(draw){
      const name='fx_layer_'+pictures.length;
      canvas.width=128;canvas.height=64;
      const g=canvas.getContext('2d');g.translate(64,32);draw(g);
      pictures.push({fileName:name+'.png',dataUrl:canvas.toDataURL()});
      return name;
    }
    function shine(g,color,star){
      g.scale(2,1);
      const grad=g.createRadialGradient(0,0,0,0,0,32);
      grad.addColorStop(0,'#fff9df');grad.addColorStop(.23,color+'de');grad.addColorStop(1,color+'00');
      g.fillStyle=grad;g.fillRect(-32,-32,64,64);
      if(star){
        g.beginPath();
        for(let i=0;i<8;i++){
          const a=Math.PI*i/4,d=i%2?5:30;g.lineTo(d*Math.cos(a),d*Math.sin(a));
        }
        g.closePath();g.fillStyle='#fffce2';g.fill();
      }
    }
    function ripple(g,color){
      // Broken, tapered marks pick up both the reflection and its shadow.
      for(const [x,y,len,weight,ink,alpha] of [
        [-61,8,98,10,'#734451',.42],[-45,0,102,10,color,.58],
        [-40,-3,94,6,'#fff6d8',.97],[-59,-14,48,4,'#fffbe7',.86],[15,15,43,4,color,.72]
      ]){
        g.fillStyle=ink;g.globalAlpha=alpha;g.beginPath();g.moveTo(x,y);
        g.quadraticCurveTo(x+len*.3,y-weight,x+len,y-4);
        g.quadraticCurveTo(x+len*.65,y+weight,x,y);g.fill();
      }
    }
    function mark(g,color){
      for(const [a,line,ink] of [[.27,22,color],[.86,10,color],[.95,4,'#fffbe5']]){
        g.strokeStyle=ink;g.globalAlpha=a;g.lineCap='round';g.lineWidth=line;
        g.beginPath();g.moveTo(-52,6);g.bezierCurveTo(-17,4,12,-9,52,-4);g.stroke();
      }
    }
    for(const [j,z] of zones.entries()){
      const start=j/zones.length,portion=1/zones.length;
      const color=palette[z.tone],dir=z.direction==='left'?-1:1;
      const dot=z.tool==='drift'?null:texture(g=>shine(g,color,z.tool!=='backlight'&&!z.avoidScatter));
      const streak=z.tool==='backlight'?null:texture(g=>z.tool==='drift'?ripple(g,color):mark(g,color));
      const env=(t,a,b)=>smooth(t/a)*smooth((1-t)/b);
      function add(pic,width,height,motion){
        const name=slots.length?'layer_'+j+'_'+slots.length:'accent';
        const bone={name,parent:'root'},track={translate:[],scale:[],rotate:[]},keys=[];
        for(let i=0;i<n;i++){
          const t=unit((i/(n-1)-start)/portion),time=i/30;
          const [x,y,scale,angle,alpha]=motion(t);
          track.translate.push({time,x:z.x+z.w*x-left-size/2,y:top+frameHeight/2-z.y-z.h*y});
          track.scale.push({time,x:scale,y:scale});
          track.rotate.push({time,angle});
          const opacity=Math.round(255*unit(alpha)*Math.sqrt(z.strength/100));
          keys.push({time,color:'ffffff'+opacity.toString(16).padStart(2,'0')});
        }
        // The editor fits the setup pose. Keep positions there, and key
        // offsets from that pose so reopening uses the full composition.
        bone.x=track.translate[0].x;bone.y=track.translate[0].y;
        for(const key of track.translate){key.x-=bone.x;key.y-=bone.y;}
        bones.push(bone);slots.push({name,bone:name,attachment:pic});
        attachments[name]={[pic]:{width,height}};
        anim.bones[name]=track;anim.slots[name]={color:keys};
      }
      if(z.tool==='scatter'){
        for(const side of [-1,1])for(let i=0;i<11;i++){
          const k=fract(i*.618+.1),q=fract(i*.414+.24);
          const s=Math.min(z.wing,z.h)*(.105+.205*q);
          add(i%3?dot:streak,s,i%3?s:s*.48,t=>{
            const u=unit((t-.18*k)/.82),a=1-(1-u)**2;
            const offset=side*(.5-z.wing/z.w*(.79-(.07+.54*k)*a));
            return [offset,.23-(.18+.48*q)*a+.21*u*u,.42+.58*env(u,.19,.58),
              i*32+side*u*126,env(u,.22,.54)];
          });
        }
      }else if(z.tool==='backlight'){
        // The small core stays by the rim while the wider glow breathes out.
        add(dot,z.w,z.h,t=>{
          const scale=.58+.42*smooth(t/.72);
          return [0,-z.edge*(1-scale)*.5,scale,0,.86*env(t,.27,.66)];
        });
        add(dot,z.w*.72,z.h*.22,t=>[0,-z.edge*.35,.46+.54*smooth(t/.48),0,env(t,.2,.62)]);
      }else if(z.tool==='sweep'){
        const size=Math.min(z.h*.88,z.w*.11);
        add(streak,z.w*.91,z.h*.72,t=>[0,0,.6+.4*smooth(t*2),0,env(t,.25,.42)*.70]);
        if(!z.avoidScatter)for(let k=0;k<13;k++){
          const u=k/12;
          add(dot,size*.56,size*.56,t=>{
            const a=smooth((t-u*.48)/.17)*smooth((1-t)/.31);
            return [dir*(u-.5)*.89,Math.sin(8*u)*.16,.32+.68*a,t*80,a*.84];
          });
        }
        add(dot,size*1.7,size,t=>[dir*(smooth(t/.68)-.5)*.82,0,1,0,env(t,.13,.33)]);
      }else{
        // Stagger short, sheared strokes in depth; the travelling envelope
        // and the actual brush strokes move at different speeds.
        for(let k=0;k<42;k++){
          const u=fract(k*.618+.28),v=fract(k*.413+k*k*.091+.21),depth=.5+.5*v;
          const width=z.w*(.06+.105*fract(k*.29))*depth;
          const height=Math.min(z.h*.25,Math.max(6,z.h*.23*depth));
          add(streak,width,height,t=>{
            const phase=2*Math.PI*(u*1.45-t*1.32+v*.21);
            const pulse=.32+.68*Math.cos(phase*.5)**4;
            return [dir*((u-.5)*.74+(t-.5)*.084*depth),(v-.5)*.75+.026*Math.sin(phase),
              .6+.4*pulse,-2+Math.sin(phase)*1.9,env(t,.24,.44)*pulse];
          });
        }
      }
    }
    const guide={pictures,bones,slots,skins:[{name:'default',attachments}],animations:{Accent:anim}};
    return {placement,guide,hold:Math.round((n-1)*(zones.length>1?1-.53/zones.length:.35)),
      report:zones.map(z=>z.name+' · '+names[z.tool]+'（'+z.change+'）').join(' → ')};
  }
  async function build(url,w,h,p){
    const img=new Image();img.src=url;await img.decode();
    const c=document.createElement('canvas');c.width=w;c.height=h;
    const g=c.getContext('2d');g.drawImage(img,0,0);
    return compose(p,w,h,clearance(g.getImageData(0,0,w,h).data,w,h));
  }
  root.FoartSceneLayers=Object.freeze({prompt,parse,clearance,decide,build});
})(globalThis);
