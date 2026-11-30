import { Config } from "@remotion/cli/config";

Config.setVideoImageFormat("jpeg");
Config.setJpegQuality(92);
Config.setChromiumOpenGlRenderer("swangle");
Config.setConcurrency(4);
Config.setCodec("h264");
Config.setPixelFormat("yuv420p");
Config.setDelayRenderTimeoutInMilliseconds(300000);
