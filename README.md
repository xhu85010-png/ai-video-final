AI 短片生成器 - 完整可部署包 (高级可调风格)
=======================================

说明
----
这个包包含一个前端高级控制面板（public/index.html）和一个 Node.js 后端（server.js）。后端提供以下 API 路径：
- POST /api/storyboard  -> 拆分分镜（调用 OpenAI）
- POST /api/generate-image -> 生成图片（调用 Volcengine CVProcess）
- POST /api/generate-video -> 提交视频生成任务（Volcengine async）
- POST /api/tts -> ElevenLabs 配音（返回 mp3 路径）
- POST /api/music -> Suno AI 生成背景音乐（返回 mp3 路径）
- POST /api/generate -> 一键串联（storyboard->image->tts->music），返回步骤进度和生成的首帧资源

部署（本地）
----
1. 解压包并进入目录：
   cd ai_video_final_package
2. 安装依赖：
   npm install
3. 复制 .env.example 为 .env 并填入真实 API key：
   cp .env.example .env
4. 启动服务：
   npm start
5. 打开浏览器访问：http://localhost:3000

部署（Render）
----
1. 将此目录 push 到 GitHub 仓库。
2. 在 Render 创建 Web Service，连接到该 GitHub 仓库：
   Build Command: npm install
   Start Command: npm start
3. 在 Render 的 Environment Variables 中填入 .env.example 的字段并写入真实 key。
4. 部署并访问 Render 域名。

注意
----
- Volcengine (visual.volcengineapi.com) 的调用在部分账号下需要 AK/SK 签名，若出现鉴权问题，请将后端日志贴给我，我会帮你添加签名流程代码。 
- 本包为演示/部署模板，自动合成完整视频（多分镜合成、转场、字幕）需要额外合成步骤（可用 Shotstack 或 ffmpeg）。
