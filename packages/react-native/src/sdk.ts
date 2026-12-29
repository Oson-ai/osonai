import { Platform } from "react-native";

export const SDK = `react-native/${(require("../package.json") as { version: string }).version}/${Platform.OS}`;
