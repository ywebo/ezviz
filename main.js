import EZUIKit from 'ezuikit-js'

// 预初始化
EZUIKit.EZUIKitPlayer.preInit({
  url: "ezopen://open.ys7.com/BC4113026/1.live",
  accessToken: "at.acdcldewb89x24bcak7gewww084dfwsa-6f1az96spe-09b5muv-371zwaqli"
}).then((res) => {
  console.log("preInit success:", res);

  // 初始化播放器
  const player = new EZUIKit.EZUIKitPlayer({
    id: "ezuikit-player",
    accessToken: "at.acdcldewb89x24bcak7gewww084dfwsa-6f1az96spe-09b5muv-371zwaqli",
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