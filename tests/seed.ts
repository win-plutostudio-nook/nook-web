import { randomUUID } from "node:crypto";
const pad = (n: number) => String(n).padStart(2, "0");
/** Invented sample data, placed around the given moment. */
export function seed(now: number) {
  const day = (n: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + n);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const at = (n: number, clock: string) =>
    new Date(day(n) + "T" + clock).getTime();
  let made = now - 1e8;
  const base = () => ({ id: randomUUID(), created: made++ });
  const task = (title: string, over = {}) => ({
    ...base(),
    title,
    body: "",
    area: "work",
    stage: "todo",
    priority: 2,
    reminders: [],
    files: [],
    ...over,
  });
  const note = (title: string, body: string, over = {}) => ({
    ...base(),
    title,
    body,
    files: [],
    pinned: false,
    updated: made,
    ...over,
  });
  const review = note(
    "周五评审 首页改版",
    "从第一次来访的读者出发，看看从打开首页到找到下载按钮要花多久。\n\n## 评审前\n\n- [x] 首屏只留一个主要操作\n- [x] 下载按钮按系统自动选择\n- [ ] 换上新的中英文截图\n- [ ] 打印两份走查表\n\n## 走查安排\n\n| 时间 | 页面 | 重点 |\n| --- | --- | --- |\n| 10:00 | 首页 | 标题和首屏截图 |\n| 10:15 | 下载区 | 三个平台的安装包 |\n\n#工作 #设计",
    { pinned: true, updated: now - 3e6 },
  );
  const copy = task("重写首页文案", {
    stage: "doing",
    priority: 0,
    due: at(0, "23:30"),
    body: "先写三版标题\n\n- [ ] 首屏\n- [ ] 下载区",
    noteIds: [review.id],
  });
  const meeting = {
    ...base(),
    kind: "event",
    title: "首页评审",
    body: "",
    day: day(2),
    time: "10:00",
    endTime: "11:00",
    minutesBefore: [10],
    noteIds: [review.id],
  };
  const months = (
    amount: number,
    first: number,
    count: number,
    paid: number,
    estimated = false,
  ) =>
    Array.from({ length: count }, (_, i) => ({
      id: randomUUID(),
      day: day(first + i * 30),
      amount,
      ...(i < paid
        ? { paid: amount, paidAt: now }
        : estimated
          ? { estimated: true }
          : {}),
    }));
  const [a, b, c] = [randomUUID(), randomUUID(), randomUUID()];
  return {
    daily: [
      { ...base(), day: day(0), title: "傍晚去游泳" },
      { ...base(), day: day(0), title: "取修好的相机", done: now - 5e6 },
      { ...base(), day: day(1), title: "给阳台的薄荷换盆" },
      { ...base(), day: day(1), title: "寄明信片" },
      { ...base(), day: day(-1), title: "整理书架", done: now - 9e7 },
    ],
    tasks: [
      copy,
      task("核对十一月报销单", { stage: "doing", due: at(1, "12:00") }),
      task("更换净水器滤芯", {
        area: "life",
        due: at(-1, "23:59:59.999"),
        dateOnly: true,
      }),
      task("归还图书", { area: "life", due: at(-1, "18:00") }),
      task("准备周五评审的演示稿", { priority: 1, due: at(0, "23:45") }),
      task("整理第四季度访谈记录", { due: at(5, "17:00") }),
      task("更新设计系统的色板", { priority: 3 }),
      task("导出图标素材", { stage: "done", done: at(-1, "16:00") }),
      task("写组件库文档", { stage: "long" }),
      task("迁移旧博客", { stage: "hold", priority: 3 }),
    ],
    notes: [
      review,
      note(
        "周末采购",
        "- [ ] 燕麦奶\n- [ ] 番茄罐头\n- [x] 洗碗海绵\n\n#清单",
        { updated: now - 8e7 },
      ),
      note("", "留白不是空，是给要紧的事腾出位置。\n\n#摘录", {
        title: undefined,
        updated: now - 2e8,
      }),
      note("读书", "《设计心理学》第 4 章\n\n#阅读", { updated: now - 3e8 }),
    ],
    schedule: [
      {
        ...base(),
        kind: "event",
        title: "晨会",
        body: "",
        day: day(-20),
        time: "09:30",
        endTime: "09:50",
        minutesBefore: [],
        repeat: { unit: "day", interval: 1 },
      },
      {
        ...base(),
        kind: "event",
        title: "与印刷厂通话",
        body: "",
        day: day(0),
        time: "14:00",
        endTime: "14:30",
        minutesBefore: [10],
      },
      {
        ...base(),
        kind: "reminder",
        title: "给绿萝浇水",
        body: "",
        day: day(0),
        time: "19:00",
        minutesBefore: [0],
        repeat: { unit: "day", interval: 3 },
      },
      {
        ...base(),
        kind: "event",
        title: "去杭州",
        body: "",
        day: day(7),
        endDay: day(10),
        minutesBefore: [],
      },
      meeting,
    ],
    loans: [
      {
        ...base(),
        platform: "青禾银行",
        title: "车贷",
        currency: "CNY",
        body: "",
        installments: months(235000, -388, 24, 13),
      },
      {
        ...base(),
        platform: "Birch Bank",
        title: "语言课程",
        currency: "USD",
        body: "",
        installments: months(8500, -116, 10, 4),
      },
      {
        ...base(),
        platform: "青禾银行",
        title: "信用卡账单",
        currency: "CNY",
        body: "",
        installments: months(320000, -54, 5, 2, true),
      },
    ],
    boards: [
      {
        ...base(),
        name: "首页改版",
        updated: now - 6e6,
        scene: {
          view: { x: 0, y: 0, z: 1 },
          items: [
            {
              id: a,
              kind: "rect",
              x: -380,
              y: -80,
              w: 200,
              h: 96,
              value: "首屏：一句话\n加下载按钮",
            },
            {
              id: b,
              kind: "ellipse",
              x: -50,
              y: -90,
              w: 200,
              h: 116,
              value: "自动识别\n系统",
            },
            {
              id: c,
              kind: "diamond",
              x: 260,
              y: -110,
              w: 260,
              h: 150,
              value: "哪个系统",
            },
            {
              id: randomUUID(),
              kind: "arrow",
              x: 0,
              y: 0,
              w: 1,
              h: 1,
              from: a,
              to: b,
            },
            {
              id: randomUUID(),
              kind: "arrow",
              x: 0,
              y: 0,
              w: 1,
              h: 1,
              from: b,
              to: c,
            },
            {
              id: randomUUID(),
              kind: "task",
              x: -380,
              y: 100,
              w: 230,
              h: 88,
              value: copy.id,
            },
            {
              id: randomUUID(),
              kind: "note",
              x: -80,
              y: 100,
              w: 230,
              h: 88,
              value: review.id,
            },
            {
              id: randomUUID(),
              kind: "schedule",
              x: 220,
              y: 100,
              w: 230,
              h: 88,
              value: meeting.id,
            },
          ],
        },
      },
    ],
  };
}
