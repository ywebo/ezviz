import EZUIKit from 'ezuikit-js'

// 预初始化
EZUIKit.EZUIKitPlayer.preInit({
  url: "ezopen://open.ys7.com/BC4113026/1.live",
  accessToken: "at.1erb8ffs87r7v3o858tghlb4dzd4pol6-2vfdi5ome4-02k5oa3-5a0cctbcb"
}).then((res) => {
  console.log("preInit success:", res);

  // 初始化播放器
  const player = new EZUIKit.EZUIKitPlayer({
    id: "ezuikit-player",
    accessToken: "at.1erb8ffs87r7v3o858tghlb4dzd4pol6-2vfdi5ome4-02k5oa3-5a0cctbcb",
    url: "ezopen://open.ys7.com/BC4113026/1.live",
    deviceSerial: "BC4113026",
    deviceVerificationCode: "OBRPLE",
    width: 600,
    height: 400,
    template: "pcLive",
    handleError: (err) => {
      console.error("播放异常:", err);
    }
  });

}).catch((err) => {
  console.error("preInit fail:", err);
});