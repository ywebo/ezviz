const axios = require("axios");
const fs = require("fs");
const path = require("path");
require("dotenv").config();

const ACCESS_TOKEN = process.env.EZVIZ_ACCESS_TOKEN;
const DEVICE_SERIAL = process.env.EZVIZ_DEVICE_SERIAL;

const LOG_DIR = path.join(__dirname, "../logs");
const LOG_FILE = path.join(LOG_DIR, "alarm_log.jsonl");
const STATE_FILE = path.join(LOG_DIR, "alarm_state.json");

const POLL_INTERVAL_MS = 10000; // 每10秒查一次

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
  } catch {
    return {
      seenAlarmIds: []
    };
  }
}

function saveState(state) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), "utf-8");
}

function appendAlarmLog(alarm) {
  const record = {
    recordTime: new Date().toISOString(),
    alarmId: alarm.alarmId,
    alarmName: alarm.alarmName,
    alarmType: alarm.alarmType,
    alarmTime: alarm.alarmTime,
    alarmTimeText: new Date(alarm.alarmTime).toLocaleString(),
    deviceSerial: alarm.deviceSerial,
    channelNo: alarm.channelNo,
    isEncrypt: alarm.isEncrypt,
    isChecked: alarm.isChecked,
    alarmPicUrl: alarm.alarmPicUrl || null,
    raw: alarm
  };

  fs.appendFileSync(LOG_FILE, JSON.stringify(record) + "\n", "utf-8");
  console.log("记录新告警：", record.alarmId, record.alarmType, record.alarmTimeText);
}

async function fetchAlarmList() {
  const now = Date.now();

  // 查最近10分钟，避免漏掉刚产生的告警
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

  const res = await axios.post(
    "https://open.ys7.com/api/lapp/alarm/device/list",
    body.toString(),
    {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      }
    }
  );

  return res.data;
}

async function poll() {
  try {
    const state = loadState();
    const seenSet = new Set(state.seenAlarmIds);

    const data = await fetchAlarmList();

    if (data.code !== "200") {
      console.error("查询告警失败：", data);
      return;
    }

    const alarms = data.data || [];

    for (const alarm of alarms) {
      if (!seenSet.has(alarm.alarmId)) {
        appendAlarmLog(alarm);
        seenSet.add(alarm.alarmId);
      }
    }

    // 只保留最近1000条 alarmId，防止 state 文件越来越大
    state.seenAlarmIds = Array.from(seenSet).slice(-1000);
    saveState(state);

    console.log(`[${new Date().toLocaleString()}] 本次查询 ${alarms.length} 条告警`);
  } catch (err) {
    console.error("轮询异常：", err.response?.data || err.message);
  }
}

poll();
setInterval(poll, POLL_INTERVAL_MS);