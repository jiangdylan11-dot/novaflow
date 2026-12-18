// An elongated material has an axis, not a point. Vision supplies a rough
// segment on the reference. Recover the visible metallic ridge on the actual
// pixels before creating any tracks. Geometry is always in source pixels.
(function(root){
  'use strict';
  const fail=(ok,message)=>{if(!ok)throw Error(message)};
  const unit=t=>Math.max(0,Math.min(1,t));
  const smooth=t=>unit(t)**2*(3-2*unit(t));
  const prompt=[
    '还有一种方案，要求元素附着在细长材质本体、保留原有纹理时，用 binding 代替 art/motion 和 layers。不要用点状爆开或外框背光冒充属性。按图选择发散分叉的 arcs 放电或贴着材质翻卷的 embers 燃烧。需要有清晰窄长的反光边，否则不选。',
    '只标发光材质本身两端，从根部到末端，避开手、连接件和握持处。数组是按全图宽高的千分坐标 [x,y]，左上为原点。duration 30至45帧，power 力度30至90。',
    '{"target":"实际物件和位置","reason":"造型与主次判断","duration":整数,"binding":{"from":[整数,整数],"to":[整数,整数],"tool":"arcs 或 embers","power":整数}}'
  ].join('\n');
  function parse(p){
    const b=p.binding,number=x=>typeof x==='string'&&/^(0|[1-9]\d{0,2}|1000)$/.test(x)?Number(x):x;
    const inRange=(v,l,r)=>Number.isInteger(v)&&v>=l&&v<=r;
    const point=xy=>Array.isArray(xy)&&xy.length===2&&xy.every(v=>inRange(number(v),0,1000));
    const duration=number(p.duration),power=number(b?.power);
    fail(typeof p.target==='string'&&p.target.trim()&&p.target.length<=40&&typeof p.reason==='string'&&
      p.reason.trim()&&p.reason.length<=160&&inRange(duration,30,45)&&inRange(power,30,90)&&
      ['arcs','embers'].includes(b?.tool)&&point(b.from)&&point(b.to)&&!p.layers&&!p.motion&&!p.art,
      '没有可靠的附着位置和材质动作，未执行。');
    const from=b.from.map(number),to=b.to.map(number);
    fail(Math.hypot(to[0]-from[0],to[1]-from[1])>=25,'标出的两端太接近，未改动。');
    const stages=p.target+' · '+(b.tool==='arcs'?'沿材质分叉放电':'沿材质卷起火舌');
    return {target:p.target,choice:'binding',duration,stages,decision:'取舍　'+stages+'。'+p.reason,
      binding:{from,to,tool:b.tool,power}};
  }
  function fit(data,w,h,{from,to}){
    const ax=from[0]*w/1000,ay=from[1]*h/1000,bx=to[0]*w/1000,by=to[1]*h/1000;
    const length=Math.hypot(bx-ax,by-ay),angle=Math.atan2(by-ay,bx-ax);
    fail(length>=36&&length<=900,'目标太短或太长，无法可靠定位材质。');
    const luma=(x,y)=>{
      x=Math.round(x);y=Math.round(y);
      if(x<0||x>=w||y<0||y>=h)return -1;
      const i=(y*w+x)*4;
      return data[i+3]<220?-1:(data[i]*3+data[i+1]*6+data[i+2])*.1;
    };
    // Seek a coherent highlight bounded by two darker edges. A single
    // border or large flat bright patch cannot satisfy both comparisons.
    function response(x,y,dx,dy,r){
      const a=luma(x+dy*r,y-dx*r),b=luma(x-dy*r,y+dx*r),v=luma(x,y);
      if(Math.min(a,b,v)<0)return 0;
      return Math.max(0,Math.min(95,v-Math.max(a,b)*.72-Math.min(a,b)*.28-12))*unit((v-86)/76);
    }
    let best;
    function scan(a,d,r){
      const dx=Math.cos(a),dy=Math.sin(a),x=(ax+bx)/2-dy*d,y=(ay+by)/2+dx*d;
      let sum=0,hits=0;
      for(let i=0;i<38;i++){
        const u=length*(i-18.5)/40;
        const s=response(x+dx*u,y+dy*u,dx,dy,r);
        sum+=s;if(s>14)hits++;
      }
      const score=(sum/38+hits*.68)*(1-.96*Math.abs(d)/length-.43*Math.abs(a-angle))-.32*r;
      if(!best||score>best.score)best={x,y,dx,dy,a,d,r,score,hits};
    }
    const range=Math.min(58,length*.24),step=Math.max(1,length*.005);
    const radii=[.033,.046,.063,.083].map(f=>Math.min(26,Math.max(2.5,length*f)));
    for(let k=-21;k<=21;k+=1.5)for(let d=-range;d<=range;d+=step)
      for(const r of radii)scan(angle+k*Math.PI/180,d,r);
    const rough=best;
    for(let k=-6;k<=6;k++)for(let j=-5;j<=5;j++)for(const r of [rough.r*.9,rough.r,rough.r*1.1])
      scan(rough.a+k*.003,rough.d+j*step*.27,r);
    fail(best.hits>=17&&best.score>=23,'无法在目标附近确认连贯的材质边缘，未覆盖画面。');
    const {x,y,dx,dy,r}=best;
    // A predicted segment can include a grip or run past a reflective tip.
    // Follow the strongest contiguous ridge, using a narrow band to absorb
    // sub-pixel bends, without joining two unrelated glints across a gap.
    const n=100,quality=[];
    for(let i=-12;i<=112;i++){
      const t=length*(i/n-.5),cx=x+t*dx,cy=y+t*dy;
      let s=0;
      for(const k of [-.34,-.17,0,.17,.34]){
        const px=cx-dy*k*r,py=cy+dx*k*r;
        const v=luma(px,py);
        if(v<145)continue;
        const flank=side=>Math.min(...[.8,1,1.16,1.33].map(f=>luma(px+dy*r*f*side,py-dx*r*f*side)));
        const a=flank(-1),b=flank(1);
        if(Math.min(a,b)<0)continue;
        const edge=unit((v-Math.max(a,b)-8)/34);
        const contrast=unit((v-Math.min(a,b))/54);
        s=Math.max(s,93*contrast*edge*unit((v-140)/37));
      }
      quality.push(s);
    }
    const limit=Math.max(21,[...quality].sort((a,b)=>b-a)[27]*.6);
    const sustained=i=>quality.slice(i-2,i+3).filter(v=>v>=limit).length>=3;
    let lo=0,hi=0,start=0,total=0,record=0;
    for(let i=2;i<quality.length-2;i++){
      const strong=sustained(i);
      if(!total)start=i;
      total=Math.max(0,total+(strong?1:-3));
      if(total>record){record=total;lo=start-12;hi=i-12;}
    }
    fail(hi-lo>=33&&record>=26,'找不到足够长的连续附着面。');
    const t=length*((hi+lo)/(2*n)-.5),span=length*(hi-lo)/n;
    // Keep a reserve for fringes at the two attachment boundaries.
    return {x:x+t*dx,y:y+t*dy,dx,dy,length:span*.82};
  }
  // Textures are authored in tangent space. The metal highlight is a
  // separate track from the live discharge, so a change to its reach
  // never stretches the underlying object or its reflected light.
  function paint(g,arc,variant,axis){
    let seed=1639+variant*7243;
    const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    function stroke(points,color,width){
      g.lineJoin='round';g.lineCap='round';g.lineWidth=width;g.strokeStyle=color;
      g.beginPath();for(const [x,y] of points)g.lineTo(x,y);g.stroke();
    }
    function bolt(points,width){
      for(const [ink,m] of [['#3538ed42',11],['#2274ff88',5],['#42ddffea',2.25],['#efffff',.87]])
        stroke(points,ink,width*m);
    }
    function tongue(x,y,dx,dy,s){
      g.beginPath();g.moveTo(x-s,y);
      g.bezierCurveTo(x-2*s,y+dy*.52,x+dx+s*.25,y+dy*.4,x+dx,y+dy);
      g.bezierCurveTo(x+dx+s*1.35,y+dy*.66,x-s*.2,y+dy*.49,x+s,y);
      g.quadraticCurveTo(x,y-dy*.27,x-s,y);g.fill();
    }
    if(arc){
      // Broken leaders rejoin the reflective edge. Branches start on a
      // leader, then split on different tangents and taper to a fine tip.
      const path=[];
      const along=(i,count)=>Math.sin(Math.PI*i/count);
      for(let i=0;i<=24;i++){
        const band=along(i,24);
        path.push([12+488*i/24+band*(rand()-.5)*23,
          128+band*(Math.sin(i*.77+variant*1.8)*23+(rand()-.5)*40)]);
      }
      const fork=(start,dx,dy,width)=>{
        const [x,y]=start;
        const p=[start];
        for(let i=1;i<=7;i++){
          const t=i/7,bend=along(i,7)*(rand()-.5)*.58;
          p.push([x+dx*t-dy*bend,y+dy*t+dx*bend]);
        }
        bolt(p.slice(0,4),width);bolt(p.slice(3,6),width*.7);bolt(p.slice(5),width*.38);
        return p;
      };
      for(const dir of [-1,1]){
        for(let k=0;k<3;k++){
          const i=3+6*k+Math.floor(rand()*5),at=path[i];
          const reach=(65+rand()*55)*along(i,24)*dir-(at[1]-128);
          const forked=fork(at,(rand()-.45)*116,reach,1.3+rand()*1.1);
          if(k!==1)fork(forked[3],(rand()-.5)*70,reach*.36,1.05);
        }
      }
      bolt(path,3.15);
    }else{
      // Flame tongues lean upward in screen space even if the predicted
      // endpoints are reversed. Keep the opposite silhouette sparse.
      for(const dir of [-1,1]){
        const up=dir*axis.dx<=0,count=up?5:3;
        for(let i=0;i<count;i++){
          const u=(i+.14+rand()*.72)/count,scale=Math.sin(Math.PI*u);
          const x=46+u*420,y=128+dir*5;
          const dx=-axis.dy*(31+rand()*66)*scale;
          const dy=dir*(15+scale*(up?32+rand()*83:12+rand()*32)),s=(26+rand()*32)*(.5+.5*scale);
          g.fillStyle='#a41608bf';tongue(x,y,dx,dy,s*1.12);
          g.fillStyle='#ff5108';tongue(x,y,dx*.9,dy*.91,s);
          g.fillStyle='#ffb111';tongue(x,y,dx*.76,dy*.72,s*.84);
          g.fillStyle='#fff4a8';tongue(x,y,dx*.35,dy*.47,s*.55);
        }
      }
    }
  }

  function compose(p,w,h,axis){
    const {dx,dy,x,y,length}=axis,{tool,power}=p.binding,n=p.duration,arc=tool==='arcs';
    const side=2*Math.ceil(length*.64+6);
    fail(side<=1024,'附着范围超出可导出画布。');
    const left=Math.round(x-side/2),top=Math.round(y-side/2);
    const hold=Math.floor((n-1)*.29),settle=Math.ceil((n-1)*.72);
    const placement={width:w,height:h,left,top,size:side,frameHeight:side,span:side,settle,material:tool};
    const bones=[{name:'root'},{name:'surface',parent:'root',rotation:-Math.atan2(dy,dx)*180/Math.PI,
      x:x-left-side/2,y:top+side/2-y},{name:'release',parent:'surface'}];
    const slots=[],pictures=[],attachments={},anim={bones:{release:{scale:[]}},slots:{}};
    const canvas=document.createElement('canvas');
    function texture(draw){
      const name='fx_layer_'+pictures.length;
      canvas.width=512;canvas.height=256;
      draw(canvas.getContext('2d'));
      pictures.push({fileName:name+'.png',dataUrl:canvas.toDataURL()});
      return name;
    }
    const pulse=t=>smooth((t-.28)/.12)*smooth((.71-t)/.31);
    const energy=Math.sqrt(power/90);
    const range=anim.bones.release.scale;
    for(let i=0;i<n;i++){
      const t=i/(n-1);
      range.push({time:i/30,x:1,y:.58+.42*pulse(t)});
    }
    const add=(name,parent,pic,width,height,motion)=>{
      const track={translate:[],scale:[],rotate:[]},color=[];
      bones.push({name,parent});slots.push({name,bone:name,attachment:pic});
      attachments[name]={[pic]:{width,height}};
      for(let i=0;i<n;i++){
        const t=i/(n-1),time=i/30,[u,v,sx,sy,a,opacity]=motion(t);
        track.translate.push({time,x:u*length,y:v*length});track.rotate.push({time,angle:a});
        track.scale.push({time,x:sx,y:sy});
        color.push({time,color:'ffffff'+Math.round(255*unit(opacity*energy)).toString(16).padStart(2,'0')});
      }
      anim.bones[name]=track;anim.slots[name]={color};
    };
    const glow=texture(g=>{
      g.translate(256,128);g.scale(2,1);
      const light=g.createRadialGradient(0,0,0,0,0,128);
      light.addColorStop(0,arc?'#ccffff':'#fff2aa');
      light.addColorStop(.28,arc?'#44caff':'#ff9c0c');
      light.addColorStop(1,arc?'#1738f900':'#ff410000');
      g.fillStyle=light;g.fillRect(-128,-128,256,256);
    });
    add('accent','surface',glow,length*.81,length*.22,t=>
      [0,0,.42+.58*smooth(t/.35),.5+.5*pulse(t),0,.66*smooth(t/.28)*smooth((1-t)/.48)]);
    for(const sign of [-1,1]){
      add(sign<0?'rim_A':'rim_B','surface',glow,length*.78,length*.053,t=>{
        const a=smooth(t/.32);
        return [-(1-a)*.3,.026*sign,.23+.77*a,1,0,smooth(t/.18)*smooth((1-t)/.45)*.87];
      });
    }
    // Short alternating branches, long overlapping flames. The envelope
    // returns to zero before the untouched reflection fades.
    for(let k=0;k<5;k++){
      const pic=texture(g=>paint(g,arc,k,axis));
      add('discharge_'+k,'release',pic,length*.81,length*(arc ? .4:.58),t=>{
        const q=unit((t-.22-k*(arc ? .085:.081))/(arc ? .18:.20));
        return [(q-.5)*.04,0,.94+.06*q,.57+.43*Math.sin(q*Math.PI),0,
          smooth(q/.3)*smooth((1-q)/.52)*(.53+.47*pulse(t))];
      });
    }
    const mote=texture(g=>{
      g.fillStyle=arc?'#86dfff':'#ff7716';g.beginPath();
      g.moveTo(0,128);g.lineTo(322,20);g.lineTo(512,128);g.lineTo(322,236);g.fill();
      g.fillStyle=arc?'#ffffff':'#ffefac';g.beginPath();g.ellipse(314,128,130,54,0,0,Math.PI*2);g.fill();
    });
    const fract=v=>v-Math.floor(v);
    for(let k=0;k<22;k++){
      const sign=k%2?1:-1,u=fract(.61*k+.13),r=fract(k*.379+.17);
      const spread=(.078+.13*r)*Math.sin(Math.PI*(.09+.82*u));
      const size=length*(.022+.055*fract(k*.31));
      add('fragment_'+k,'release',mote,size,Math.max(1,size*.18),t=>{
        const a=unit((t-.3-.11*fract(k*.17))/.34),s=1-(1-a)**2;
        return [(.58*u-.295)+.078*s,sign*(.024+s*spread),1.1-.75*a,1,
          sign*(36+53*fract(k*.23))+a*70,smooth(a/.12)*smooth((1-a)/.65)];
      });
    }
    const guide={bones,slots,pictures,skins:[{name:'default',attachments}],animations:{Accent:anim}};
    return {placement,guide,hold,report:p.stages+'，保留原材质，反光和爆发分轨可改'};
  }
  async function build(url,w,h,p){
    const img=new Image();img.src=url;await img.decode();
    const c=document.createElement('canvas');c.width=w;c.height=h;
    const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
    const axis=fit(ctx.getImageData(0,0,w,h).data,w,h,p.binding);
    return compose(p,w,h,axis);
  }
  function request(text){
    const words=text.split(/[，。！？,]/).find(part=>/爆发|迸发|释放|冲击/.test(part)&&/范围|幅度|扩散|散开/.test(part));
    if(!words||/不改|不要|不变|不用|保持|保留|别改/.test(words))return '';
    const larger=/放开|扩大|放大|更大|宽些|大一|散开/.test(words);
    const smaller=/收一|里收|缩小|更小|小一|收拢|收紧/.test(words);
    return larger===smaller?'':larger?'expand':'contract';
  }
  function revise(anim,m){
    const keys=anim.bones?.release?.scale;
    fail(keys?.length===m.duration&&Number.isInteger(m.settle)&&m.hold<m.settle-2&&m.settle<m.duration,
      '爆发轨道已经变动，未覆盖。');
    for(let i=m.hold+1;i<m.settle;i++){
      const t=(i-m.hold)/(m.settle-m.hold);
      keys[i].y*=1+(m.pending==='expand' ? .45:-.4)*smooth(t/.25)*smooth((1-t)/.38);
    }
    return anim;
  }
  root.FoartMaterialMotion=Object.freeze({prompt,parse,fit,build,request,revise});
})(globalThis);
