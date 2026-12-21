const hardlineDemo = {
  folder: "/Users/example/Downloads/Torrents",
  items: [
    {id:"a",name:"Northern Skies · 4K restoration",kind:"Video",bytes:2920577762,total:4294967296,down:8.6,up:0.34,done:false,status:"Downloading"},
    {id:"b",name:"Coastal Survey · Pacific atlas",kind:"Archive",bytes:859832320,total:859832320,done:true,seed:true,up:2.4,status:"✓ Complete"},
    {id:"c",name:"Birdsong · Estuary field recordings",kind:"Folder",bytes:178257920,total:524288000,down:3.2,up:0.12,done:false,status:"Downloading"},
    {id:"d",name:"Alpine trails · Offline maps",kind:"Archive",bytes:398458880,total:524288000,done:false,paused:true,status:"Paused"},
    {id:"e",name:"City lights · Short film",kind:"Video",bytes:671088640,total:671088640,done:true,seed:false,status:"✓ Complete"}
  ]
};

if (typeof module !== "undefined") module.exports = hardlineDemo;
