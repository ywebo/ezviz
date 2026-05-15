const express = require("express");
const cors = require("cors");
const axios = require("axios");
const fs = require("fs");
const path = require("path");
require("dotenv").config();

const app = express();

const ACCESS_TOKEN = process.env.EZVIZ_ACCESS_TOKEN;
const DEVICE_SERIAL = process.env.EZVIZ_DEVICE_SERIAL;
const DEVICE_VERIFY_CODE = process.env.EZVIZ_DEVICE_VERIFY_CODE;
const CHANNEL_NO = process.env.EZVIZ_CHANNEL_NO || "1";

const SERVER_PORT = Number(process.env.SERVER_PORT || 3000);
const CAPTURE_INTERVAL_MS = Number(process.env.CAPTURE_INTERVAL_MS || 10000);
const HUMAN_DETECT_CONFIDENCE = Number(process.env.HUMAN_DETECT_CONFIDENCE || 60);

const OPEN_API_BASE = "https://open.ys7.com";

const LOG_DIR = path.join(__dirname, "logs");
const SNAPSHOT_DIR = path.join(LOG_DIR, "snapshots");
const CHECK_LOG_FILE = path.join(LOG_DIR, "capture_check_log.jsonl");

let loopTimer = null;
let loopRunning = false;
let captureRunning = false;
let lastError = null;

if (!ACCESS_TOKEN || !DEVICE_SERIAL || !DEVICE_VERIFY_CODE) {
  console.error("缺少 EZVIZ_ACCESS_TOKEN、EZVIZ_DEVICE_SERIAL 或 EZVIZ_DEVICE_VERIFY_CODE，请检查 .env 文件");
  process.exit(1);
}

if (!fs.existsSync(LOG_DIR)) {
  fs.mkdirSync(LOG_DIR, {
    recursive: true
  });
}

if (!fs.existsSync(SNAPSHOT_DIR)) {
  fs.mkdirSync(SNAPSHOT_DIR, {
    recursive: true
  });
}

app.use(cors());
app.use(express.json());
app.use("/snapshots", express.static(SNAPSHOT_DIR));

function appendJsonLine(filePath, data) {
  fs.appendFileSync(filePath, JSON.stringify(data) + "\n", "utf-8");
}

function readJsonLines(filePath) {
  if (!fs.existsSync(filePath)) {
    return [];
  }

  const content = fs.readFileSync(filePath, "utf-8").trim();

  if (!content) {
    return [];
  }

  return content
    .split("\n")
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch (err) {
        return null;
      }
    })
    .filter(Boolean);
}

function buildSnapshotFileName() {
  const now = new Date();

  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const hh = String(now.getHours()).padStart(2, "0");
  const mi = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");
  const ms = String(now.getMilliseconds()).padStart(3, "0");

  return `${yyyy}${mm}${dd}_${hh}${mi}${ss}_${ms}.jpg`;
}

function formatTime(date = new Date()) {
  return date.toLocaleString();
}

async function postForm(url, params, extraHeaders = {}) {
  const body = new URLSearchParams(params);

  const response = await axios.post(url, body.toString(), {
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      ...extraHeaders
    },
    timeout: 30000
  });

  return response.data;
}

/**
 * 设备端侦测开关
 *
 * type = 0 关闭
 * type = 4 活动侦测
 * type = 8 人形检测
 */
async function setDeviceDetectSwitch(type) {
  let result = await postForm(
    `${OPEN_API_BASE}/api/v3/device/detect/switch/set`,
    {
      deviceSerial: DEVICE_SERIAL,
      type: String(type)
    },
    {
      accessToken: ACCESS_TOKEN,
      deviceSerial: DEVICE_SERIAL
    }
  );

  // 有些文档里这个接口把设备序列号字段写成 diskCapacity，这里做一次兼容重试
  if (result.code === "10001") {
    result = await postForm(
      `${OPEN_API_BASE}/api/v3/device/detect/switch/set`,
      {
        diskCapacity: DEVICE_SERIAL,
        type: String(type)
      },
      {
        accessToken: ACCESS_TOKEN,
        deviceSerial: DEVICE_SERIAL
      }
    );
  }

  return result;
}

/**
 * 调用设备抓拍接口，返回 picUrl
 */
async function captureDeviceImage() {
  return postForm(`${OPEN_API_BASE}/api/lapp/device/capture`, {
    accessToken: ACCESS_TOKEN,
    deviceSerial: DEVICE_SERIAL,
    channelNo: String(CHANNEL_NO)
  });
}

/**
 * 下载抓拍图片
 */
async function downloadImageAsBuffer(imageUrl) {
  const response = await axios.get(imageUrl, {
    responseType: "arraybuffer",
    timeout: 30000
  });

  return Buffer.from(response.data);
}

/**
 * 调用萤石人形检测接口，使用 base64 上传图片
 */
async function detectHumanByBase64(imageBase64) {
  return postForm(`${OPEN_API_BASE}/api/lapp/intelligence/human/analysis/detect`, {
    accessToken: ACCESS_TOKEN,
    dataType: "1",
    image: imageBase64,
    operation: "rect",
    confidence: String(HUMAN_DETECT_CONFIDENCE)
  });
}

/**
 * 执行一次抓拍和人形检测
 */
async function captureAndDetectOnce() {
  if (captureRunning) {
    return {
      skipped: true,
      message: "上一轮抓拍检测还没有结束，本轮跳过"
    };
  }

  captureRunning = true;

  const recordTime = new Date();

  try {
    console.log(`[${formatTime(recordTime)}] 开始抓拍`);

    const captureResult = await captureDeviceImage();

    if (captureResult.code !== "200") {
      const errorRecord = {
        id: `${Date.now()}_capture_error`,
        recordTime: recordTime.toISOString(),
        recordTimeText: formatTime(recordTime),
        success: false,
        stage: "capture",
        message: "设备抓拍失败",
        captureResult
      };

      appendJsonLine(CHECK_LOG_FILE, errorRecord);

      return errorRecord;
    }

    const picUrl = captureResult.data && captureResult.data.picUrl;

    if (!picUrl) {
      const errorRecord = {
        id: `${Date.now()}_no_pic_url`,
        recordTime: recordTime.toISOString(),
        recordTimeText: formatTime(recordTime),
        success: false,
        stage: "capture",
        message: "抓拍成功，但没有返回 picUrl",
        captureResult
      };

      appendJsonLine(CHECK_LOG_FILE, errorRecord);

      return errorRecord;
    }

    const imageBuffer = await downloadImageAsBuffer(picUrl);
    const imageBase64 = imageBuffer.toString("base64");

    const fileName = buildSnapshotFileName();
    const filePath = path.join(SNAPSHOT_DIR, fileName);

    fs.writeFileSync(filePath, imageBuffer);

    console.log("抓拍图片已保存：", filePath);

    const humanResult = await detectHumanByBase64(imageBase64);
    const humanData = humanResult.data || {};

    const humanLocations = Array.isArray(humanData.locations)
      ? humanData.locations
      : [];

    const humanNumber = humanLocations.length;
    const humanExists = humanNumber > 0;

    const record = {
      id: `${Date.now()}_${fileName}`,
      recordTime: recordTime.toISOString(),
      recordTimeText: formatTime(recordTime),
      success: humanResult.code === "200",
      message: humanResult.msg || "",
      deviceSerial: DEVICE_SERIAL,
      channelNo: CHANNEL_NO,
      snapshotFileName: fileName,
      snapshotUrl: `/snapshots/${fileName}`,
      sourcePicUrl: picUrl,
      imageSize: imageBuffer.length,
      humanExists,
      humanNumber,
      humanLocations,
      humanDetectRaw: humanResult
    };

    appendJsonLine(CHECK_LOG_FILE, record);

    if (record.humanExists) {
      console.log("检测到人形，人数：", record.humanNumber);
    } else {
      console.log("本次未检测到人形");
    }

    return record;
  } catch (err) {
    const errorData = err.response && err.response.data ? err.response.data : {
      message: err.message
    };

    const errorRecord = {
      id: `${Date.now()}_error`,
      recordTime: recordTime.toISOString(),
      recordTimeText: formatTime(recordTime),
      success: false,
      stage: "exception",
      message: "抓拍或人形检测异常",
      error: errorData
    };

    lastError = errorData;
    appendJsonLine(CHECK_LOG_FILE, errorRecord);

    return errorRecord;
  } finally {
    captureRunning = false;
  }
}

async function runLoopOnceSafely() {
  const result = await captureAndDetectOnce();

  if (result && result.error) {
    lastError = result.error;
  }

  return result;
}

function startHumanLoop() {
  if (loopTimer) {
    return {
      running: true,
      message: "定时抓拍人形检测已经在运行"
    };
  }

  loopRunning = true;

  runLoopOnceSafely();

  loopTimer = setInterval(() => {
    runLoopOnceSafely();
  }, CAPTURE_INTERVAL_MS);

  return {
    running: true,
    intervalMs: CAPTURE_INTERVAL_MS,
    message: "定时抓拍人形检测已启动"
  };
}

function stopHumanLoop() {
  if (loopTimer) {
    clearInterval(loopTimer);
    loopTimer = null;
  }

  loopRunning = false;

  return {
    running: false,
    message: "定时抓拍人形检测已停止"
  };
}

app.get("/api/player-config", (req, res) => {
  res.json({
    code: "200",
    data: {
      accessToken: ACCESS_TOKEN,
      deviceSerial: DEVICE_SERIAL,
      deviceVerificationCode: DEVICE_VERIFY_CODE,
      channelNo: CHANNEL_NO,
      url: `ezopen://open.ys7.com/${DEVICE_SERIAL}/${CHANNEL_NO}.live`
    }
  });
});

app.get("/api/status", (req, res) => {
  res.json({
    code: "200",
    data: {
      loopRunning,
      captureRunning,
      intervalMs: CAPTURE_INTERVAL_MS,
      lastError
    }
  });
});

app.post("/api/device-human/on", async (req, res) => {
  try {
    const result = await setDeviceDetectSwitch(8);

    res.json({
      code: "200",
      message: "已请求开启设备端人形检测",
      ezvizResult: result
    });
  } catch (err) {
    res.status(500).json({
      code: "500",
      message: "开启设备端人形检测失败",
      error: err.response && err.response.data ? err.response.data : err.message
    });
  }
});

app.post("/api/device-human/off", async (req, res) => {
  try {
    const result = await setDeviceDetectSwitch(0);

    res.json({
      code: "200",
      message: "已请求关闭设备端侦测",
      ezvizResult: result
    });
  } catch (err) {
    res.status(500).json({
      code: "500",
      message: "关闭设备端侦测失败",
      error: err.response && err.response.data ? err.response.data : err.message
    });
  }
});

app.post("/api/human-loop/start", (req, res) => {
  const result = startHumanLoop();

  res.json({
    code: "200",
    data: result
  });
});

app.post("/api/human-loop/stop", (req, res) => {
  const result = stopHumanLoop();

  res.json({
    code: "200",
    data: result
  });
});

app.post("/api/capture-once", async (req, res) => {
  const result = await captureAndDetectOnce();

  res.json({
    code: "200",
    data: result
  });
});

app.get("/api/snapshots", (req, res) => {
  const records = readJsonLines(CHECK_LOG_FILE)
    .filter((item) => item.snapshotUrl)
    .reverse()
    .slice(0, 50);

  res.json({
    code: "200",
    data: records
  });
});

app.listen(SERVER_PORT, () => {
  console.log(`本地后端已启动：http://localhost:${SERVER_PORT}`);
  console.log("前端请继续使用 npm run dev 启动");
});