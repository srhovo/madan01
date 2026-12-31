'use strict';
// 隔离验收资料。故意包含同一服务的两种单位和非默认档位，避免以名称关联个人价格。
module.exports=function fixture(price=100,id='demo'){
 const meta=id=>({id,createdAt:1000,updatedAt:1000});
 const lib={...meta('standard'),name:'常驻',
   items:[{...meta('practice-hour'),serviceType:'陪练',settleType:'hour',unitPrice:price,aliases:['双人练习']},
    {...meta('practice-round'),serviceType:'陪练',settleType:'round',unitPrice:35,aliases:['双人练习']}],
   rules:[{...meta('daily'),kind:'exact',serviceName:'日常',prices:{hour:40,round:20}},
     {...meta('stars'),kind:'rankRange',rangeLabel:'低星',rankType:'star',minStar:0,maxStar:25,namedRanks:[],prices:{normal:{round:22,hour:55},carry:{round:30,hour:75},starGuarantee:{round:42}}}],
   surcharges:[{...meta('microphone'),name:'开麦',keywords:['开麦'],enabled:true,prices:{round:2,hour:5}}],
   giftMemories:[{...meta('moon'),serviceType:'月亮',mode:'fixed',unitPrice:10},{...meta('red'),serviceType:'红包',mode:'variable'}]};
 const other={...lib,id:'early',name:'赛季初',items:[{...lib.items[0],unitPrice:80}]};
 return {priceLibraries:{activeLibraryId:lib.id,schemaVersion:3,libraries:[lib,other]},
   playableNames:[{name:'平安',original:'平安',timestamp:1000}],
   bossMemory:[{name:'阿晴',paiDan:'阿派',discount:0.9}],
   modeRatios:{mode1:{customRatios:[{id:'three',name:'三七分',group:10,platform:20,earning:70}]},mode2:{customRatios:[]}},
   nameLearningData:{corrections:[{original:'晴添',corrected:'晴天'}],commonNames:['笑笑'],ignoredNames:[{name:'占位'}]}};
};
