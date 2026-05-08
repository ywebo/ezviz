const axios = require("axios");
require("dotenv").config();

const ACCESS_TOKEN = process.env.EZVIZ_ACCESS_TOKEN;
const DEVICE_SERIAL = process.env.EZVIZ_DEVICE_SERIAL;
const CHANNEL_NO = "1";

if (!ACCESS_TOKEN || !DEVICE_SERIAL) {
  console.error("缺少 EZVIZ_ACCESS_TOKEN 或 EZVIZ_DEVICE_SERIAL，请检查 .env 文件");
  process.exit(1);
}

async function ezvizPost(apiPath, params = {}) {
  const body = new URLSearchParams({
    accessToken: ACCESS_TOKEN,
    deviceSerial: DEVICE_SERIAL,
    ...params
  });

  const res = await axios.post(
    `https://open.ys7.com${apiPath}`,
    body.toString(),
    {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      }
    }
  );

  return res.data;
}

// 开启视频加密
async function encryptOn() {
  return ezvizPost("/api/lapp/device/encrypt/on");
}

// 关闭视频加密
async function encryptOff() {
  return ezvizPost("/api/lapp/device/encrypt/off");
}

// 布防 / 撤防
// 1 = 布防，0 = 撤防
async function setDefence(isDefence) {
  return ezvizPost("/api/lapp/device/defence/set", {
    isDefence: String(isDefence)
  });
}

// 云台开始控制
// direction:
// 0 上，1 下，2 左，3 右，4 左上，5 左下，6 右上，7 右下
async function ptzStart(direction, speed = 1) {
  return ezvizPost("/api/lapp/device/ptz/start", {
    channelNo: CHANNEL_NO,
    direction: String(direction),
    speed: String(speed)
  });
}

// 云台停止控制
async function ptzStop(direction) {
  return ezvizPost("/api/lapp/device/ptz/stop", {
    channelNo: CHANNEL_NO,
    direction: String(direction)
  });
}

// 云台移动一小段时间后自动停止
async function ptzMove(direction, durationMs = 800, speed = 1) {
  const startResult = await ptzStart(direction, speed);

  await new Promise(resolve => setTimeout(resolve, durationMs));

  const stopResult = await ptzStop(direction);

  return {
    startResult,
    stopResult
  };
}

// 导出函数，给其他文件调用
module.exports = {
  encryptOn,
  encryptOff,
  setDefence,
  ptzStart,
  ptzStop,
  ptzMove
};

// 命令行调用入口
if (require.main === module) {
  const action = process.argv[2];

  async function main() {
    let result;

    if (action === "encrypt-on") {
      result = await encryptOn();
    } else if (action === "encrypt-off") {
      result = await encryptOff();
    } else if (action === "defence-on") {
      result = await setDefence(1);
    } else if (action === "defence-off") {
      result = await setDefence(0);
    } else if (action === "left") {
      result = await ptzMove(2);
    } else if (action === "right") {
      result = await ptzMove(3);
    } else if (action === "up") {
      result = await ptzMove(0);
    } else if (action === "down") {
      result = await ptzMove(1);
    } else {
      console.log(`
可用命令：
node scripts/camera-control.cjs encrypt-on
node scripts/camera-control.cjs encrypt-off
node scripts/camera-control.cjs defence-on
node scripts/camera-control.cjs defence-off
node scripts/camera-control.cjs left
node scripts/camera-control.cjs right
node scripts/camera-control.cjs up
node scripts/camera-control.cjs down
`);
      return;
    }

    console.log("操作结果：", result);
  }

  main().catch(err => {
    console.error("操作失败：", err.response?.data || err.message);
  });
}