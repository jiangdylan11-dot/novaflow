// Visual direction for a single, unobstructed UI cue. The model picks the
// focal point and motion. Only local, bounded animation data reaches Spine.
(function(root){
  'use strict';
  const paths={trace:'沿边追光',gather:'两侧汇流'};
  const colors={ice:'#5ce4ff',gold:'#ffbd47',green:'#4ef2ad',purple:'#ce8eff',fire:'#ff773e'};
  function brief(message){
    return [
      '你是游戏界面动效设计师。看全图和委托，自己判断第一读点。先比较两种不同运动，依据图中现有内容、留白和产品目标选一个。不能凭文件名推断。没有可靠落点或两种方案都不合适只回 {}。只输出 JSON。',
      '委托 '+message,
      '可用路径 trace 沿圆形目标外侧近距离追光，范围约为半径的 1.1 至 1.2 倍。gather 用两股曲线粒子在半径 2 倍之内收向外缘，按留白选水平或垂直。两者都留空目标内部。比较视觉节奏和产品得失，每案25字以内，选择理由30字内。不要把尚未执行的遮挡或碰撞当成事实。',
      '中心 x1000、y1000 是全图从左上起的千分坐标，radius 是目标半径占短边的百分比整数 3 到 18。duration 为总帧数 24 到 45，30fps，strength 亮度 35 到 90。tone 取 ice gold green purple fire。axis 取 horizontal 或 vertical 表示汇流方向，clockwise 表示追光方向。',
      '{"target":"画面位置及名称","x1000":整数,"y1000":整数,"radius":整数,"trace":"沿边方案得失","gather":"汇流方案得失","choice":"trace或gather","reason":"为何这条更适合此处","tone":"色调","axis":"方向","clockwise":true,"duration":整数,"strength":整数}'
    ].join('\n');
  }
  function parse(raw){
    let p;
    try{p=JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/g,''));}catch{}
    const bounds={x1000:[20,980],y1000:[20,980],radius:[3,18],duration:[24,45],strength:[35,90]};
    const valid=Object.entries(bounds).every(([k,[min,max]])=>{
      if(typeof p?.[k]==='string'&&/^[1-9]\d{0,2}$/.test(p[k]))p[k]=Number(p[k]);
      return Number.isInteger(p?.[k])&&p[k]>=min&&p[k]<=max;
    });
    if(!valid||!['target','trace','gather','reason'].every(k=>typeof p[k]==='string'&&
        p[k].trim().length>=(k==='target'?2:6)&&p[k].length<=(k==='target'?40:160))||
        p.trace.trim()===p.gather.trim()||typeof p.choice!=='string'||!Object.hasOwn(paths,p.choice)||
        typeof p.tone!=='string'||!Object.hasOwn(colors,p.tone)||typeof p.clockwise!=='boolean'||
        !['horizontal','vertical'].includes(p.axis))throw Error('没有得到两个可比较的方向和有效落点，未执行。');
    const decision='取舍　'+p.target+' · '+paths[p.choice]+'。'+p.reason;
    return {...p,decision,description:'方案预估\n沿边追光　'+p.trace+'\n两侧汇流　'+p.gather+'\n'+decision};
  }
  // Find the coherent outer edge near the rough visual estimate. A bright
  // highlight, a line, or empty space alone is not a valid anchor.
  function fit(data,w,h,seedX,seedY,estimate){
    const rays=Array.from({length:48},(_,i)=>[Math.cos(i*Math.PI/24),Math.sin(i*Math.PI/24)]);
    const at=(x,y)=>4*(Math.round(y)*w+Math.round(x));
    let best=0,circle;
    function scan(cx,cy,reach,lo,hi,step){
      for(let y=cy-reach;y<=cy+reach;y+=step)for(let x=cx-reach;x<=cx+reach;x+=step){
        const delta=Math.hypot(x-seedX,y-seedY)/estimate;
        if(delta>.55)continue;
        for(let r=lo;r<=hi;r+=step){
          if(Math.min(x,y,w-1-x,h-1-y)<r+3)continue;
          let support=0,power=0;
          for(const [dx,dy] of rays){
            const i=at(x+dx*(r-1),y+dy*(r-1)),j=at(x+dx*(r+2),y+dy*(r+2));
            const contrast=Math.max(data[i]-data[j],data[i+1]-data[j+1],data[i+2]-data[j+2]);
            if(contrast>=20){support++;power+=Math.min(100,contrast);}
          }
          const score=(power+support*55)/rays.length-10*delta-9*Math.abs(1-r/estimate);
          if(support>=rays.length*.52&&score>best){best=score;circle={x,y,r};}
        }
      }
    }
    const step=Math.max(2,Math.round(estimate/26)),reach=step*12;
    scan(seedX,seedY,reach,Math.round(estimate*.46),Math.ceil(estimate*1.4),step);
    if(!circle)throw Error('轮廓不够明确，无法安全留出图案，未执行。');
    const {x,y,r}=circle;
    scan(x,y,step,r-step,r+step,1);
    // A glyph inside a ring can have stronger contrast than its border.
    // Keep the outer supported ring when both share a center.
    const inner=circle;
    best=0;
    scan(inner.x,inner.y,3,Math.ceil(inner.r*1.17),Math.min(Math.round(estimate*1.5),Math.round(inner.r*1.5)),1);
    return circle;
  }
  // Sweep the full footprint of both incoming streams on the source image.
  // Strong edges inside either lane usually belong to text or another control.
  function flowAxis(data,w,h,{x,y,r},preferred){
    const step=Math.max(1,Math.round(r/48));
    function clear(axis){
      const vertical=axis==='vertical';
      for(const sign of [-1,1]){
        let count=0,edges=0;
        for(let i=Math.floor(1.15*r);i<=Math.ceil(1.96*r);i+=step){
          for(let j=-Math.ceil(.58*r);j<=Math.ceil(.58*r);j+=step){
            const u=x+(vertical?j:sign*i),v=y+(vertical?sign*i:j);
            if(Math.min(u,v,w-1-u,h-1-v)<step)return false;
            const k=4*(v*w+u);
            let edge=0;
            for(const d of [4*step,4*step*w]){
              for(let c=0;c<3;c++)edge=Math.max(edge,Math.abs(data[k+c+d]-data[k+c-d]));
            }
            if(edge>=30)edges++;
            count++;
          }
        }
        if(edges>count*.02)return false;
      }
      return true;
    }
    if(clear(preferred))return preferred;
    const other=preferred==='vertical'?'horizontal':'vertical';
    if(clear(other))return other;
    throw Error('两侧通道都靠近文字或图案，无法安全制作这版引导。');
  }
  async function locate(url,w,h,p){
    const img=new Image();img.src=url;await img.decode();
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
    const data=ctx.getImageData(0,0,w,h).data;
    const {x,y,r}=fit(data,w,h,Math.round(w*p.x1000/1000),
      Math.round(h*p.y1000/1000),Math.round(Math.min(w,h)*p.radius/100));
    const ext=p.choice==='trace'?1.26:1.96,half=Math.ceil(r*(ext+.06));
    const axis=p.choice==='gather'?flowAxis(data,w,h,{x,y,r},p.axis):p.axis;
    const vertical=axis==='vertical',short=p.choice==='trace'?half:Math.ceil(r*.65);
    if(r<18||half>512||Math.min(x,w-x)<(vertical?short:half)||Math.min(y,h-y)<(vertical?half:short))
      throw Error('落点周围没有足够的可用空间，未制作。');
    return {size:2*half,span:2*r,left:x-half,top:y-half,width:w,height:h,...(p.choice==='gather'?{axis}:{})};
  }
  // Each moving part gets its own editable bone and opacity track. The
  // background is packaged for preview only and is never a skeleton slot.
  function build(p,placement){
    const {size,span}=placement,r=span/2,n=p.duration,tone=colors[p.tone];
    const texture=(name,w,h,paint)=>{
      const c=document.createElement('canvas');
      c.width=w;c.height=h;
      const g=c.getContext('2d');g.translate(w/2,h/2);g.scale(r,r);
      g.lineCap='round';g.lineJoin='round';paint(g);
      pictures.push({fileName:name+'.png',dataUrl:c.toDataURL()});
      return {name,width:w,height:h};
    };
    const pictures=[],bones=[{name:'root'}],slots=[],attachments={},anim={slots:{},bones:{}};
    const ramp=t=>t*t*(3-2*t),clamp=v=>Math.min(1,Math.max(0,v));
    const frames=fn=>Array.from({length:n},(_,i)=>({time:i/30,...fn(i/(n-1))}));
    function layer(name,pic,curves,gain=1,delay=0){
      bones.push({name,parent:'root'});
      slots.push({name,bone:name,attachment:pic.name});
      attachments[name]={[pic.name]:{width:pic.width,height:pic.height}};
      anim.bones[name]=curves;
      anim.slots[name]={color:frames(t=>{
        const env=ramp(clamp((t-delay)*4.1))*ramp(clamp((1-t)*2.25));
        const opacity=Math.round(255*gain*env*Math.sqrt(p.strength/100));
        return {color:'ffffff'+opacity.toString(16).padStart(2,'0')};
      })};
    }
    function line(g,draw,width){
      for(const [color,k,a] of [[tone,2.4,.24],[tone,1.45,.78],['#f7ffff',.58,1]]){
        g.beginPath();draw();g.lineWidth=k*width;g.strokeStyle=color;g.globalAlpha=a;g.stroke();
      }
      g.globalAlpha=1;
    }
    function bead(g,x,y,s){
      const gradient=g.createRadialGradient(x,y,0,x,y,s);
      gradient.addColorStop(0,'#ffffff');gradient.addColorStop(.24,'#f3ffff');
      gradient.addColorStop(.47,tone);gradient.addColorStop(1,tone+'00');
      g.fillStyle=gradient;g.beginPath();g.arc(x,y,s,0,2*Math.PI);g.fill();
    }
    if(p.choice==='trace'){
      const dir=p.clockwise?1:-1;
      const crest=texture('accent',size,size,g=>{
        g.scale(1,dir);
        const angle=-Math.PI*.46;
        for(let j=0;j<34;j++){
          const t=j/34;
          line(g,()=>g.arc(0,0,1.155,angle*(1-t),angle*(1-t-1/34)),.005+.048*t*t);
        }
        line(g,()=>g.arc(0,0,1.123,-.9,-.41),.013);
        bead(g,1.155,0,.048);
        for(let i=0;i<9;i++){
          const a=-.29-i*.17,d=i%2?1.194:1.123;
          bead(g,Math.cos(a)*d,Math.sin(a)*d,.014+.011*(i%3));
        }
        // Constrain soft fringes as well as the visible cores. Texture
        // filtering samples between texels as these bones rotate.
        g.globalCompositeOperation='destination-in';
        g.beginPath();g.arc(0,0,1.158,0,2*Math.PI);g.lineWidth=.086;
        g.strokeStyle='#fff';g.stroke();
      });
      for(let k=0;k<2;k++){
        layer(k?'wake':'accent',crest,{rotate:frames(t=>({angle:k*180-dir*(32+192*ramp(t))}))},k ? .83:1,k*.065);
      }
    }else{
      const w=Math.ceil(.44*r),h=Math.ceil(.52*r);
      const ripple=texture('accent',w,h,g=>{
        line(g,()=>{g.moveTo(.18,-.17);g.bezierCurveTo(.05,-.2,-.15,-.085,-.162,0);
          g.bezierCurveTo(-.08,.105,.06,.12,.18,.09);},.044);
        line(g,()=>{g.moveTo(-.12,.09);g.quadraticCurveTo(-.02,.22,.14,.17)},.018);
        bead(g,-.15,0,.058);bead(g,.16,-.067,.031);
      });
      const d=Math.ceil(r*.13);
      const drop=texture('fx_guide_drop',d,d,g=>bead(g,0,0,.058));
      const orientation=placement.axis==='vertical'?Math.PI/2:0;
      for(let side=0;side<2;side++){
        const angle=orientation+side*Math.PI,cos=Math.cos(angle),sin=Math.sin(angle);
        for(let k=0;k<7;k++){
          const delay=side*.055+k*.029;
          const name=k?'spray_'+side+'_'+k:side?'return':'accent';
          const move=frames(t=>{
            const f=ramp(clamp((t-delay)/.69)),wave=Math.sin(Math.PI*f);
            const x=r*(1.72-f*.34+(k ? .05*Math.sin(k*4):0));
            const y=r*(k?Math.sin(2.4*k)*(.44-.14*f)+.09*wave:.16*wave-.10);
            return {x:x*cos-y*sin,y:x*sin+y*cos};
          });
          layer(name,k?drop:ripple,{translate:move,rotate:[{time:0,angle:angle*180/Math.PI}]},
            k ? .5+.13*(k%4):1,delay);
        }
      }
    }
    return {pictures,bones,slots,skins:[{name:'default',attachments}],animations:{Accent:anim}};
  }
  root.FoartMotionChoice=Object.freeze({brief,parse,locate,fit,flowAxis,build});
})(globalThis);
