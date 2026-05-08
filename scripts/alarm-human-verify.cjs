const axios = require("axios");
const fs = require("fs");
const path = require("path");
require("dotenv").config();

const { detectHumanByImageUrl } = require("./human-ai-detect.cjs");

const ACCESS_TOKEN = process.env.EZVIZ_ACCESS_TOKEN;
const DEVICE_SERIAL = process.env.EZVIZ_DEVICE_SERIAL;

const POLL_INTERVAL_MS = 10000;

// 15010 = intelligentDetection = 智能检测告警
const SMART_DETECTION_ALARM_TYPE = 15010;

const LOG_DIR = path.join(__dirname, "../logs");
const LOG_FILE = path.join(LOG_DIR, "verified_human_detect_log.jsonl");
const STATE_FILE = path.join(LOG_DIR, "verified_human_detect_state.json");

if (!ACCESS_TOKEN || !DEVICE_SERIAL) {
  console.error("缺少 EZVIZ_ACCESS_TOKEN 或 EZVIZ_DEVICE_SERIAL，请检查 .env 文件");
  process.exit(1);
}

if (!fs.existsSync(LOG_DIR)) {
  fs.mkdirSync(LOG_DIR);
}

function loadState() {
  if (!fs.existsSync(STATE_FILE)) {
    return {
      seenAlarmIds: []
    };
  }

  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf-8"));
  } catch (err) {
    return {
      seenAlarmIds: []
    };
  }
}

function saveState(state) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), "utf-8");
}

function formatTime(timeValue) {
  if (!timeValue) {
    return "";
  }

  return new Date(Number(timeValue)).toLocaleString();
}

function isSmartDetectionAlarm(alarm) {
  return Number(alarm.alarmType) === SMART_DETECTION_ALARM_TYPE;
}

async function fetchDeviceAlarmList() {
  const now = Date.now();

  const startTime = now - 10 * 60 * 1000;
  const endTime = now;

  const body = new URLSearchParams({
    accessToken: ACCESS_TOKEN,
    deviceSerial: DEVICE_SERIAL,
    startTime: String(startTime),
    endTime: String(endTime),
    alarmType: "-1",
    status: "2",
    pageStart: "0",
    pageSize: "50"
  });

  const response = await axios.post(
    "https://open.ys7.com/api/lapp/alarm/device/list",
    body.toString(),
    {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      }
    }
  );

  return response.data;
}

function saveVerifiedHumanRecord(alarm, humanResult) {
  const record = {
    eventCategory: "human_detection",
    eventName: "人形检测确认事件",

    verifyMethod: "alarmPicUrl + 萤石人形检测接口",
    recordTime: new Date().toISOString(),

    alarmId: alarm.alarmId,
    alarmType: alarm.alarmType,
    alarmTypeName: "智能检测告警",
    alarmName: alarm.alarmName,

    alarmTime: alarm.alarmTime,
    alarmTimeText: formatTime(alarm.alarmTime),

    deviceSerial: alarm.deviceSerial,
    channelNo: alarm.channelNo,

    alarmPicUrl: alarm.alarmPicUrl || null,

    humanExists: humanResult.data?.exists === true,
    humanLocations: humanResult.data?.locations || [],
    humanNumber: humanResult.data?.number ?? null,

    humanDetectRaw: humanResult,
    alarmRaw: alarm
  };

  fs.appendFileSync(LOG_FILE, JSON.stringify(record) + "\n", "utf-8");

  console.log("确认检测到人形：");
  console.log("告警ID：", record.alarmId);
  console.log("告警时间：", record.alarmTimeText);
  console.log("人形结果：", record.humanExists);
  console.log("人形坐标：", JSON.stringify(record.humanLocations));
  console.log("告警图片：", record.alarmPicUrl);
  console.log("--------------------------------");
}

async function handleAlarm(alarm) {
  if (!isSmartDetectionAlarm(alarm)) {
    console.log(`跳过非智能检测告警：alarmType=${alarm.alarmType}`);
    return;
  }

  if (!alarm.alarmPicUrl) {
    console.log(`智能检测告警没有 alarmPicUrl，无法做人形二次确认：${alarm.alarmId}`);
    return;
  }

  console.log("发现智能检测告警，开始做人形检测确认：", alarm.alarmId);

  const humanResult = await detectHumanByImageUrl(alarm.alarmPicUrl, {
    operation: "rect",
    confidence: 60
  });

  if (humanResult.code !== "200") {
    console.log("人形检测接口返回异常：", humanResult);
    return;
  }

  const exists = humanResult.data?.exists === true;

  if (exists) {
    saveVerifiedHumanRecord(alarm, humanResult);
  } else {
    console.log("该智能告警图片中未检测到人形：", alarm.alarmId);
  }
}

async function pollAlarmAndVerifyHuman() {
  try {
    const state = loadState();
    const seenAlarmIds = new Set(state.seenAlarmIds);

    const result = await fetchDeviceAlarmList();

    if (result.code !== "200") {
      console.error("查询告警失败：", result);
      return;
    }

    const alarms = result.data || [];

    console.log(`[${new Date().toLocaleString()}] 查询完成，本次告警数量：${alarms.length}`);

    for (const alarm of alarms) {
      if (!alarm.alarmId) {
        continue;
      }

      if (seenAlarmIds.has(alarm.alarmId)) {
        continue;
      }

      seenAlarmIds.add(alarm.alarmId);

      await handleAlarm(alarm);
    }

    state.seenAlarmIds = Array.from(seenAlarmIds).slice(-1000);
    saveState(state);
  } catch (err) {
    console.error("告警人形确认异常：", err.response?.data || err.message);
  }
}

console.log("告警图片人形检测确认脚本已启动");
console.log("设备序列号：", DEVICE_SERIAL);
console.log("流程：15010 智能告警 → alarmPicUrl → 人形检测接口 → exists=true");
console.log("--------------------------------");

pollAlarmAndVerifyHuman();
setInterval(pollAlarmAndVerifyHuman, POLL_INTERVAL_MS);