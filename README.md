<p align="center">
  <img src="docs/images/masthead.png" width="100%" alt="积微 · Calculus Studio，高等数学学习工作台">
</p>

<p align="center">
  <a href="examples/chapter-04/README.md"><strong>直接读第四章</strong></a>　·　
  <a href="examples/chapter-04/review/practice.md">试做综合题</a>　·　
  <a href="docs/guide.md">本地运行</a>　·　
  <a href="README.en.md">English</a>
</p>

**积微**把讲义和练习放在同一页。左边读推导，右边在纸上做题。卡住时只看第一步，做完再对照答案，把不稳的题留到下次复盘。

![积微工作台。左侧是不同区间的积分曲线，右侧是练习和已展开的一步提示](docs/images/workbench.png)

## 第四章　不定积分

本仓库附 **4 节精讲、1 份章末综合、43 道练习和 7 组图解**。直接点击下表即可阅读。练习页不附解答，工作台里可以逐步展开提示和关键步骤。

| 讲义 | 练习 | 先想一个问题 |
| --- | --- | --- |
| [4.1　不定积分的概念与性质](examples/chapter-04/4.1/lesson.md) | [7 题](examples/chapter-04/4.1/practice.md) | 已知左支上的一个点，能确定右支的积分常数吗？ |
| [4.2　换元积分法](examples/chapter-04/4.2/lesson.md) | [12 题](examples/chapter-04/4.2/practice.md) | 根式换元时，绝对值的符号由什么决定？ |
| [4.3　分部积分法](examples/chapter-04/4.3/lesson.md) | [8 题](examples/chapter-04/4.3/practice.md) | 选哪个因子求导，余项才更好算？ |
| [4.4　有理函数的积分](examples/chapter-04/4.4/lesson.md) | [8 题](examples/chapter-04/4.4/practice.md) | 假分式为什么先做多项式除法？ |
| [章末综合](examples/chapter-04/review/lesson.md) | [8 题](examples/chapter-04/review/practice.md) | 题目不标方法时，第一行写什么？ |

## 本地运行

安装 **Node.js 24**，从 **Code → Download ZIP** 下载并解压，在包含 `package.json` 的目录运行以下命令。

```sh
npm ci
npm run demo
```

打开 [127.0.0.1:4178](http://127.0.0.1:4178)。第一次启动会生成第四章的本地学习副本。下次运行 `npm start` 即可。

**无需配置 AI** 就能阅读、练题和复盘。讲义之外还可以展开知识图谱，逐项核对常见错误。做错的题会按 1、3、7 天的间隔安排复盘。

<details>
<summary><strong>查看换元积分的知识图谱与自查清单</strong></summary>

![换元积分的知识图谱、微分因子、根号符号和回代检查](docs/images/map.png)

</details>

<details>
<summary><strong>查看夜间阅读界面与分部积分图解</strong></summary>

![夜间模式中的分部积分面积图和练习提示](docs/images/night.png)

</details>

## 数据与配置

讲义和进度默认保存在本机。选择在线辅导后，与任务相关的题目、讲义、对话或草稿图片可能发给你配置的模型服务。请先阅读[运行指南](docs/guide.md)，了解本地备份、模型设置和数据范围。

代码使用 React、TypeScript、Vite、Express 与 KaTeX。运行 `npm run check` 可检查类型、执行测试并构建前端。

## 授权说明

本仓库公开展示代码和整理后的学习资料，暂未为项目代码或原创内容授予额外使用许可。教材与参考资料的出处见相应讲义和习题。第三方依赖及[随附字体](public/fonts/)沿用各自的许可。
