<p align="center">
  <img src="docs/images/masthead.png" width="100%" alt="积微 · Calculus Studio，高等数学学习工作台">
</p>

<p align="center">
  <a href="https://lounthinker-hash.github.io/calculus-workbench/"><strong>在线试用第四章</strong></a>　·　
  <a href="examples/chapter-04/README.md">直接读第四章</a>　·　
  <a href="examples/chapter-04/review/practice.md">试做综合题</a>　·　
  <a href="docs/guide.md">本地运行</a>　·　
  <a href="README.en.md">English</a>
</p>

> **做高数题不用一卡壳就被整页答案剧透。** 积微把讲义和练习放在同一页：左边读推导，右边在纸上动笔，卡住时只点开第一步提示，做完再对照关键步骤，错题按 1、3、7 天自动推回重练。

`免安装在线试用第四章` · `无需配置 AI 即可完整使用` · `代码 MIT / 原创讲义 CC BY-NC-SA 4.0`

![积微工作台。左侧是不同区间的积分曲线，右侧是练习和已展开的一步提示](docs/images/workbench.png)

---

## 第四章　不定积分（支持在线试用与仓库直读）

可以直接打开 **[在线试用版](https://lounthinker-hash.github.io/calculus-workbench/)**（数据保存在当前浏览器本地），也可以直接点击下表阅读仓库原稿（**4 节精讲、1 份章末综合、43 道练习和 7 组图解**）。练习页默认不附解答，工作台内可逐级展开提示并配合知识图谱核对常见扣分点。

| 讲义 | 练习 | 动笔前先想一个问题 |
| --- | --- | --- |
| [4.1　不定积分的概念与性质](examples/chapter-04/4.1/lesson.md) | [7 题](examples/chapter-04/4.1/practice.md) | 已知左支上的一个点，能确定右支的积分常数吗？ |
| [4.2　换元积分法](examples/chapter-04/4.2/lesson.md) | [12 题](examples/chapter-04/4.2/practice.md) | 根式换元时，绝对值的符号由什么决定？ |
| [4.3　分部积分法](examples/chapter-04/4.3/lesson.md) | [8 题](examples/chapter-04/4.3/practice.md) | 选哪个因子求导，余项才更好算？ |
| [4.4　有理函数的积分](examples/chapter-04/4.4/lesson.md) | [8 题](examples/chapter-04/4.4/practice.md) | 假分式为什么先做多项式除法？ |
| [章末综合](examples/chapter-04/review/lesson.md) | [8 题](examples/chapter-04/review/practice.md) | 题目不标方法时，第一行写什么？ |

<details>
<summary><strong>展开查看：换元积分知识图谱与自查清单</strong></summary>

![换元积分的知识图谱、微分因子、根号符号和回代检查](docs/images/map.png)

</details>

<details>
<summary><strong>展开查看：夜间阅读界面与分部积分面积图解</strong></summary>

![夜间模式中的分部积分面积图和练习提示](docs/images/night.png)

</details>

---

## 本地运行工作台（零 AI 配置即可使用）

1. 安装 **Node.js 24**。
2. 从页面右上角 **Code → Download ZIP** 下载并解压（或 `git clone`）。
3. 在包含 `package.json` 的目录运行：

```sh
npm ci
npm run demo
```

随后在浏览器打开 [`127.0.0.1:4178`](http://127.0.0.1:4178)。第一次启动会生成第四章的本地学习副本；下次直接运行 `npm start` 即可。

阅读讲义、分步提示、1/3/7 天错题复盘与知识图谱全部在本地完成，**不需要填写任何 API Key**。

---

## 数据与技术栈

- **数据范围**：讲义与练习进度默认保存在本机。如果启用可选的在线辅导，与当前任务相关的题目、讲义、对话或草稿图片会发送至你自己配置的模型服务。关于本地备份、模型设置和数据范围，请先看[运行指南](docs/guide.md)。
- **技术栈**：React、TypeScript、Vite、Express 与 KaTeX。运行 `npm run check` 可检查类型、执行测试并构建前端；`npm run build:pages` 可构建纯前端在线试用版。

---

## 授权说明

- **程序代码与界面组件**按 [MIT 许可证](LICENSE) 开源。
- **原创讲义、练习整理与自绘图解**按 [CC BY-NC-SA 4.0](CONTENT-LICENSE.md) 共享（仅限非商业性使用，署名并按相同方式共享）。
- 教材与参考资料的出处见相应讲义和习题；第三方依赖及[随附字体](public/fonts/)沿用各自的许可。
