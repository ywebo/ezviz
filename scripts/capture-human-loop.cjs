const axios = require("axios");
const fs = require("fs");
const path = require("path");
require("dotenv").config();

const { detectHumanByBase64 } = require("./human-ai-detect.cjs");

const ACCESS_TOKEN = process.env.EZVIZ_ACCESS_TOKEN;
const DEVICE_SERIAL = process.env.EZVIZ_DEVICE_SERIAL;
const CHANNEL_NO = process.env.EZVIZ_CHANNEL_NO || "1";

// 萤石文档建议抓拍间隔 4 秒以上，这里用 10 秒更稳
const CAPTURE_INTERVAL_MS = Number(process.env.CAPTURE_INTERVAL_MS || 10000);

// 人形检测接口图片大小最大 2M
const MAX_IMAGE_SIZE = 2 * 1024 * 1024;

const LOG_DIR = path.join(__dirname, "../logs");
const SNAPSHOT_DIR = path.join(__dirname, "../logs/snapshots");
const HUMAN_LOG_FILE = path.join(LOG_DIR, "capture_human_detect_log.jsonl");
const ALL_CHECK_LOG_FILE = path.join(LOG_DIR, "capture_check_log.jsonl");

if (!ACCESS_TOKEN || !DEVICE_SERIAL) {
  console.error("缺少 EZVIZ_ACCESS_TOKEN 或 EZVIZ_DEVICE_SERIAL，请检查 .env 文件");
  process.exit(1);
}

if (!fs.existsSync(LOG_DIR)) {
  fs.mkdirSync(LOG_DIR);
}

if (!fs.existsSync(SNAPSHOT_DIR)) {
  fs.mkdirSync(SNAPSHOT_DIR, {
    recursive: true
  });
}

function appendJsonLine(filePath, data) {
  fs.appendFileSync(filePath, JSON.stringify(data) + "\n", "utf-8");
}

function formatTime(date = new Date()) {
  return date.toLocaleString();
}

function buildSnapshotFileName() {
  const now = new Date();

  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const hh = String(now.getHours()).padStart(2, "0");
  const mi = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");

  return `${yyyy}${mm}${dd}_${hh}${mi}${ss}.jpg`;
}

/**
 * 调用萤石设备抓拍接口
 */
async function captureDeviceImage() {
  const body = new URLSearchParams({
    accessToken: ACCESS_TOKEN,
    deviceSerial: DEVICE_SERIAL,
    channelNo: String(CHANNEL_NO)
  });

  const response = await axios.post(
    "https://open.ys7.com/api/lapp/device/capture",
    body.toString(),
    {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      timeout: 30000
    }
  );

  return response.data;
}

/**
 * 下载抓拍图片，返回 Buffer
 */
async function downloadImageAsBuffer(imageUrl) {
  const response = await axios.get(imageUrl, {
    responseType: "arraybuffer",
    timeout: 30000
  });

  return Buffer.from(response.data);
}

/**
 * 把图片 Buffer 转成纯 base64
 */
function imageBufferToBase64(buffer) {
  return buffer.toString("base64");
}

/**
 * 保存抓拍图片到本地，方便你调试查看
 */
function saveSnapshot(buffer) {
  const fileName = buildSnapshotFileName();
  const filePath = path.join(SNAPSHOT_DIR, fileName);

  fs.writeFileSync(filePath, buffer);

  return filePath;
}

/**
 * 执行一次抓拍和人形检测
 */
async function captureAndDetectHumanOnce() {
  const checkTime = new Date();

  console.log(`[${formatTime(checkTime)}] 开始抓拍`);

  const captureResult = await captureDeviceImage();

  if (captureResult.code !== "200") {
    const errorRecord = {
      recordTime: checkTime.toISOString(),
      recordTimeText: formatTime(checkTime),
      stage: "capture",
      success: false,
      message: "设备抓拍失败",
      captureResult
    };

    appendJsonLine(ALL_CHECK_LOG_FILE, errorRecord);

    console.error("设备抓拍失败：", captureResult);
    return;
  }

  const picUrl = captureResult.data?.picUrl;

  if (!picUrl) {
    const errorRecord = {
      recordTime: checkTime.toISOString(),
      recordTimeText: formatTime(checkTime),
      stage: "capture",
      success: false,
      message: "抓拍成功，但没有返回 picUrl",
      captureResult
    };

    appendJsonLine(ALL_CHECK_LOG_FILE, errorRecord);

    console.error("抓拍成功，但没有返回 picUrl：", captureResult);
    return;
  }

  console.log("抓拍图片地址：", picUrl);

  const imageBuffer = await downloadImageAsBuffer(picUrl);
  const imageSize = imageBuffer.length;

  console.log("图片大小：", imageSize, "bytes");

  if (imageSize > MAX_IMAGE_SIZE) {
    const tooLargeRecord = {
      recordTime: checkTime.toISOString(),
      recordTimeText: formatTime(checkTime),
      stage: "download",
      success: false,
      message: "图片超过 2M，不能上传到人形检测接口",
      imageSize,
      picUrl
    };

    appendJsonLine(ALL_CHECK_LOG_FILE, tooLargeRecord);

    console.error("图片超过 2M，不能上传到人形检测接口");
    return;
  }

  const snapshotFilePath = saveSnapshot(imageBuffer);
  const imageBase64 = imageBufferToBase64(imageBuffer);

  console.log("已保存抓拍图片：", snapshotFilePath);
  console.log("开始上传 base64 到人形检测接口");

  const humanResult = await detectHumanByBase64(imageBase64, {
    operation: "rect",
    confidence: 60
  });

  const humanData = humanResult.data || {};

  const humanLocations = Array.isArray(humanData.locations)
    ? humanData.locations
    : [];
    
  const humanNumber = humanLocations.length;
  const humanExists = humanNumber > 0;

  const checkRecord = {
    recordTime: checkTime.toISOString(),
    recordTimeText: formatTime(checkTime),
    success: humanResult.code === "200",
    humanExists,
    humanNumber,
    humanLocations,
    deviceSerial: DEVICE_SERIAL,
    channelNo: CHANNEL_NO,
    picUrl,
    snapshotFilePath,
    imageSize,
    humanDetectRaw: humanResult
  };

  appendJsonLine(ALL_CHECK_LOG_FILE, checkRecord);

  if (humanResult.code !== "200") {
    console.error("人形检测接口返回异常：", humanResult);
    return;
  }

  if (humanExists) {
    appendJsonLine(HUMAN_LOG_FILE, {
      eventCategory: "human_detection",
      eventName: "定时抓拍人形检测事件",
      verifyMethod: "设备定时抓拍 + base64 上传 + 萤石人形检测接口",
      ...checkRecord
    });

    console.log("确认检测到人形");
    console.log("人数：", checkRecord.humanNumber);
    console.log("坐标：", JSON.stringify(checkRecord.humanLocations));
    console.log("--------------------------------");
  } else {
    console.log("本次抓拍未检测到人形");
    console.log("--------------------------------");
  }
}

/**
 * 循环执行
 */
async function startLoop() {
  console.log("定时抓拍人形检测脚本已启动");
  console.log("设备序列号：", DEVICE_SERIAL);
  console.log("通道号：", CHANNEL_NO);
  console.log("抓拍间隔：", CAPTURE_INTERVAL_MS, "ms");
  console.log("流程：抓拍 → 下载图片 → 转 base64 → 上传人形检测接口");
  console.log("--------------------------------");

  await captureAndDetectHumanOnce();

  setInterval(async () => {
    try {
      await captureAndDetectHumanOnce();
    } catch (err) {
      console.error("本轮抓拍人形检测异常：", err.response?.data || err.message);
    }
  }, CAPTURE_INTERVAL_MS);
}

startLoop().catch((err) => {
  console.error("脚本启动失败：", err.response?.data || err.message);
});