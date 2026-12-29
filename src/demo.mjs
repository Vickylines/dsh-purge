// Real bytes for the interactive example and the CLI sample directories.
const shore = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 40"><path d="M0 30Q30 0 60 25" fill="none" stroke="#185852"/></svg>';
const caption = "按路径和照片编号对应。\n";
const common = {
  "说明.md": "# 滨海自然手册\n\n演示用虚构资料，记录四处海岸观察点。\n",
  "资料/潮汐.csv": "样点,时段\n北湾,上午\n南湾,下午\n",
  "图注/海星.txt": "岩池浅水区的一颗海星。\n",
  "LICENSE.txt": "此文件仅用于演示交付中的文件名核对。\n",
};
export const samples = {
  before: {
    ...common,
    "地图/礁石滩.svg": shore,
    "资料/样点表.csv": "样点,记录数\n北湾,12\n南湾,15\n",
    "路线.md": "在灯塔集合。\n",
    "旧版索引.txt": "地图、潮汐、图注。\n",
    "草稿/北湾图注.txt": caption,
    "草稿/南湾图注.txt": caption,
  },
  after: {
    ...common,
    "图片/礁石滩.svg": shore,
    "资料/样点表.csv": "样点,记录数\n北湾,12\n南湾,16\n",
    "路线.md": "在灯塔集合，沿小路走到北湾。\n",
    "勘误.md": "南湾新增一条观察记录。\n",
    "图注/说明.txt": caption,
    "NOTICE.txt": "示例资料。\n",
  },
  redelivery: {
    ...common,
    "资料/潮汐.csv": "样点,时段\n北湾,上午\n南湾,上午\n",
    "图片/礁石滩.svg": shore,
    "资料/样点表.csv": "样点,记录数\n北湾,12\n南湾,15\n",
    "路线.md": "在码头集合，沿小路走到北湾。\n",
    "草稿/北湾图注.txt": caption,
    "图注/说明.txt": caption,
    "NOTICE.txt": "示例资料。\n",
  },
};

export function sampleFiles(which) {
  return Object.entries(samples[which]).map(([path, text]) => {
    const file = new File([text], path.split("/").at(-1), { type: "text/plain" });
    file.relativePath = which + "/" + path;
    return file;
  });
}
