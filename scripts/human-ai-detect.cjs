const axios = require("axios");
require("dotenv").config();

const ACCESS_TOKEN = process.env.EZVIZ_ACCESS_TOKEN;

if (!ACCESS_TOKEN) {
  console.error("缺少 EZVIZ_ACCESS_TOKEN，请检查 .env 文件");
  process.exit(1);
}

/**
 * 调用萤石人形检测接口：base64 方式
 *
 * dataType = 1 表示上传 base64 编码的二进制图片数据
 *
 * @param {string} imageBase64 纯 base64 图片数据，不要带 data:image/jpeg;base64, 前缀
 * @param {object} options 配置项
 * @param {number} options.confidence 置信度，默认 60
 * @param {string} options.operation number=返回人数，rect=返回坐标
 */
async function detectHumanByBase64(imageBase64, options = {}) {
  const confidence = options.confidence || 60;
  const operation = options.operation || "rect";

  const pureBase64 = imageBase64.replace(/^data:image\/\w+;base64,/, "");

  const body = new URLSearchParams({
    accessToken: ACCESS_TOKEN,
    dataType: "1",
    image: pureBase64,
    operation,
    confidence: String(confidence)
  });

  const response = await axios.post(
    "https://open.ys7.com/api/lapp/intelligence/human/analysis/detect",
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
 * 调用萤石人形检测接口：图片 URL 方式
 *
 * dataType = 0 表示上传图片 URL
 *
 * @param {string} imageUrl 图片 URL
 * @param {object} options 配置项
 */
async function detectHumanByImageUrl(imageUrl, options = {}) {
  const confidence = options.confidence || 60;
  const operation = options.operation || "rect";

  const body = new URLSearchParams({
    accessToken: ACCESS_TOKEN,
    dataType: "0",
    image: imageUrl,
    operation,
    confidence: String(confidence)
  });

  const response = await axios.post(
    "https://open.ys7.com/api/lapp/intelligence/human/analysis/detect",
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

module.exports = {
  detectHumanByBase64,
  detectHumanByImageUrl
};

// 单独测试 base64 文件用法：
// node scripts/human-ai-detect.cjs base64.txt
if (require.main === module) {
  const fs = require("fs");
  const path = require("path");

  const filePath = process.argv[2];

  if (!filePath) {
    console.log("用法：");
    console.log("node scripts/human-ai-detect.cjs base64.txt");
    process.exit(0);
  }

  const absolutePath = path.resolve(filePath);
  const imageBase64 = fs.readFileSync(absolutePath, "utf-8");

  detectHumanByBase64(imageBase64, {
    operation: "rect",
    confidence: 60
  })
    .then((result) => {
      console.log("人形检测结果：");
      console.log(JSON.stringify(result, null, 2));
    })
    .catch((err) => {
      console.error("人形检测失败：", err.response?.data || err.message);
    });
}


