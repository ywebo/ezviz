import EZUIKit from "ezuikit-js";

const API_BASE = "http://localhost:3000";

const statusBox = document.getElementById("status-box");
const snapshotList = document.getElementById("snapshot-list");

function setStatus(message, data) {
  if (data) {
    statusBox.textContent = `${message}\n${JSON.stringify(data, null, 2)}`;
  } else {
    statusBox.textContent = message;
  }
}

async function requestJson(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Content-Type": "application/json"
    },
    ...options
  });

  const data = await response.json();

  if (!response.ok) {
    throw data;
  }

  return data;
}

async function postJson(path) {
  return requestJson(path, {
    method: "POST"
  });
}

async function initPlayer() {
  try {
    const configResult = await requestJson("/api/player-config");
    const config = configResult.data;

    await EZUIKit.EZUIKitPlayer.preInit({
      url: config.url,
      accessToken: config.accessToken
    });

    console.log("preInit success");

    const player = new EZUIKit.EZUIKitPlayer({
      id: "ezuikit-player",
      accessToken: config.accessToken,
      url: config.url,
      deviceSerial: config.deviceSerial,
      deviceVerificationCode: config.deviceVerificationCode,
      width: 600,
      height: 400,
      template: "pcLive",
      handleError: (err) => {
        console.error("播放异常:", err);
        setStatus("播放器异常", err);
      }
    });

    window.ezuikitPlayer = player;
  } catch (err) {
    console.error("播放器初始化失败:", err);
    setStatus("播放器初始化失败", err);
  }
}

function drawHumanBoxes(img, canvas, locations) {
  const imageWidth = img.clientWidth;
  const imageHeight = img.clientHeight;

  canvas.width = imageWidth;
  canvas.height = imageHeight;
  canvas.style.width = `${imageWidth}px`;
  canvas.style.height = `${imageHeight}px`;

  const ctx = canvas.getContext("2d");

  ctx.clearRect(0, 0, imageWidth, imageHeight);

  if (!locations || locations.length === 0) {
    return;
  }

  const naturalWidth = img.naturalWidth;
  const naturalHeight = img.naturalHeight;

  const scaleX = imageWidth / naturalWidth;
  const scaleY = imageHeight / naturalHeight;

  ctx.strokeStyle = "red";
  ctx.lineWidth = 3;
  ctx.font = "14px Arial";
  ctx.fillStyle = "red";

  locations.forEach((box, index) => {
    const x = box.x * scaleX;
    const y = box.y * scaleY;
    const width = box.width * scaleX;
    const height = box.height * scaleY;

    ctx.strokeRect(x, y, width, height);
    ctx.fillText(`人形 ${index + 1}`, x + 4, Math.max(y - 6, 14));
  });
}

function createSnapshotCard(item) {
  const card = document.createElement("div");
  card.className = "snapshot-card";

  const wrap = document.createElement("div");
  wrap.className = "snapshot-image-wrap";

  const img = document.createElement("img");
  img.src = `${API_BASE}${item.snapshotUrl}`;
  img.alt = "抓拍图片";

  const canvas = document.createElement("canvas");

  img.onload = () => {
    drawHumanBoxes(img, canvas, item.humanLocations || []);
  };

  wrap.appendChild(img);
  wrap.appendChild(canvas);

  const meta = document.createElement("div");
  meta.className = "snapshot-meta";

  const humanClass = item.humanExists ? "human-yes" : "human-no";
  const humanText = item.humanExists ? "检测到人形" : "未检测到人形";

  meta.innerHTML = `
    <div>时间：${item.recordTimeText || ""}</div>
    <div>结果：<span class="${humanClass}">${humanText}</span></div>
    <div>人数：${item.humanNumber || 0}</div>
    <div>坐标：${JSON.stringify(item.humanLocations || [])}</div>
    <div>文件：${item.snapshotFileName || ""}</div>
  `;

  card.appendChild(wrap);
  card.appendChild(meta);

  return card;
}

async function refreshSnapshots() {
  try {
    const result = await requestJson("/api/snapshots");
    const list = result.data || [];

    snapshotList.innerHTML = "";

    if (list.length === 0) {
      snapshotList.innerHTML = "<div>暂无抓拍图片</div>";
      return;
    }

    list.forEach((item) => {
      snapshotList.appendChild(createSnapshotCard(item));
    });
  } catch (err) {
    console.error("刷新图片列表失败:", err);
    setStatus("刷新图片列表失败", err);
  }
}

async function bindButtons() {
  document.getElementById("btn-device-human-on").addEventListener("click", async () => {
    try {
      setStatus("正在开启设备端人形检测...");
      const result = await postJson("/api/device-human/on");
      setStatus("设备端人形检测开启请求已发送", result);
    } catch (err) {
      setStatus("开启设备端人形检测失败", err);
    }
  });

  document.getElementById("btn-device-human-off").addEventListener("click", async () => {
    try {
      setStatus("正在关闭设备端侦测...");
      const result = await postJson("/api/device-human/off");
      setStatus("设备端侦测关闭请求已发送", result);
    } catch (err) {
      setStatus("关闭设备端侦测失败", err);
    }
  });

  document.getElementById("btn-loop-start").addEventListener("click", async () => {
    try {
      setStatus("正在启动循环抓拍识别...");
      const result = await postJson("/api/human-loop/start");
      setStatus("循环抓拍识别已启动", result);
      setTimeout(refreshSnapshots, 1500);
    } catch (err) {
      setStatus("启动循环抓拍识别失败", err);
    }
  });

  document.getElementById("btn-loop-stop").addEventListener("click", async () => {
    try {
      setStatus("正在停止循环抓拍识别...");
      const result = await postJson("/api/human-loop/stop");
      setStatus("循环抓拍识别已停止", result);
    } catch (err) {
      setStatus("停止循环抓拍识别失败", err);
    }
  });

  document.getElementById("btn-capture-once").addEventListener("click", async () => {
    try {
      setStatus("正在手动抓拍识别...");
      const result = await postJson("/api/capture-once");
      setStatus("手动抓拍识别完成", result);
      await refreshSnapshots();
    } catch (err) {
      setStatus("手动抓拍识别失败", err);
    }
  });

  document.getElementById("btn-refresh").addEventListener("click", async () => {
    await refreshSnapshots();
    setStatus("图片列表已刷新");
  });
}

initPlayer();
bindButtons();
refreshSnapshots();

setInterval(refreshSnapshots, 5000);