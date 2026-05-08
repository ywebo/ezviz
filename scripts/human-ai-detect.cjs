const axios = require("axios");
require("dotenv").config();

const ACCESS_TOKEN = process.env.EZVIZ_ACCESS_TOKEN;

if (!ACCESS_TOKEN) {
  console.error("缺少 EZVIZ_ACCESS_TOKEN，请检查 .env 文件");
  process.exit(1);
}

/**
 * 调用萤石人形检测接口
 * @param {string} imageUrl 图片地址
 * @param {object} options 配置项
 * @param {number} options.confidence 置信度，默认 60
 * @param {string} options.operation number=返回人数，rect=返回坐标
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
      }
    }
  );

  return response.data;
}

module.exports = {
  detectHumanByImageUrl
};

// 单独测试用：node scripts/human-ai-detect.cjs 图片URL
if (require.main === module) {
  const imageUrl = process.argv[2];

  if (!imageUrl) {
    console.log("用法：");
    console.log("node scripts/human-ai-detect.cjs 图片URL");
    process.exit(0);
  }

  detectHumanByImageUrl(imageUrl, {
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