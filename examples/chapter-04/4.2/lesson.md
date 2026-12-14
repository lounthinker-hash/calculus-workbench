## 总览｜本节全貌与题眼地图

§4.1 的基本积分表只收了十几条最简单的原函数，遇到复合函数、三角高次幂或二次根式就会立刻卡壳。**换元积分法**本质上是把复合函数求导法则倒过来用，是整章乃至后续定积分、微分方程最核心的计算引擎。

面对一道陌生积分，先在草稿纸上写出你看中的**内层函数的微分**——如果它和题中已有的因子只差一个常数，就直接**凑微分**（第一类换元）；如果还剩难缠的二次根式或分母高次幂，再考虑用一个新变量表示 $x$（第二类换元）。换元的目的是得到较易计算的积分。它可以直接化为基本积分，也可以为下一步分部积分作准备。

> **换元检查**　把代换关系和微分写在同一行。代入后逐项检查常数因子、变量和取值范围，回代时尤其注意 $\sqrt{t^2}=|t|$。
> $$
> \frac{e^x}{\sqrt{e^x-1}}\,\mathrm{d}x = 2\,\mathrm{d}\sqrt{e^x-1}
> $$
> 就完成了本节负责的关键一步，再把外面的因子 $x$ 留下来衔接 §4.3 的分部积分法。

### 本节知识点全貌与一眼分流表

| 核心分点 | 一眼识别的题眼特征 | 核心动作与区别 | 同济第八版上册坐标 |
|---|---|---|---|
| **一、凑微分** | 某个内层函数的导数（或只差常数倍）已经出现在被积式旁边 | 把导数因子写成 $\mathrm{d}u$，将其余因子也用 $u$ 表示 | 定理 1、例 5、例 9（书 P.189–192） |
| **二、三角函数的积分** | $\sin^m x\cos^n x$ 同角乘积，或 $\sin Ax\cos Bx$ 等异角乘积 | 同角有奇次幂就拆一个留作微分；双偶次幂降幂；异角先积化和差 | 同角正余弦见例 12、15，正切与正割见例 16、17，异角积化和差见例 20（书 P.192–195） |
| **三、三角代换去根号** | 含 $\sqrt{a^2-x^2}$、$\sqrt{x^2+a^2}$、$\sqrt{x^2-a^2}$ 且外头缺导数因子 | 借勾股恒等式把根号化为单项三角函数，同时锁定角的范围以便回代 | 定理 2、例 21–23（书 P.195–198） |
| **四、倒代换与配方** | 分母带 $x$ 的高次幂，或根号内/分母里的二次式含一次项 | 高次分母试 $t=1/x$ 翻转约幂；含一次项的二次式先配方平移成标准型 | 例 24、例 26、例 27（书 P.200–202） |

---

## 一、凑微分：把导数因子送进微分号

### 题眼识别：什么时候先想凑微分？

看到积号里有个“套着壳子”的内层结构 $\varphi(x)$（比如对数、根式、二次多项式、指数的幂次），**先扫一眼它旁边的乘积因子**：如果把 $\varphi(x)$ 求导后，除了前面差个非零常数倍之外，正好就是旁边躺着的那个因子，那就立刻走第一类换元法。

### 核心原理与严格条件

**定理 1（第一类换元法，书 P.189–190）**：设 $F'(u)=f(u)$（即 $f(u)$ 具有原函数 $F(u)$），$\varphi(x)$ 在所考察的区间内可微，且值域 $\varphi(x)$ 落在 $F$ 的定义区间内。由复合函数求导的链式法则，有换元公式
$$
\int f\bigl(\varphi(x)\bigr)\varphi'(x)\,\mathrm{d}x = \left[\int f(u)\,\mathrm{d}u\right]_{u=\varphi(x)} = F\bigl(\varphi(x)\bigr) + C.
$$

**实操心法——先单写微分等式，再动手代入**：不要在脑子里硬算系数和负号，把 $\mathrm{d}u = \varphi'(x)\,\mathrm{d}x$ 单独写出来，再反解出题中已有的因子。

有时换元后还要改写余下的因子。**题源**　课本例 3，书 P.190。对 $\int x^2/(x+2)^3\,\mathrm{d}x$，令 $u=x+2$ 后被积函数化为 $(u-2)^2/u^3$，可以拆成幂函数之和。

**题源**　课本例 5，书 P.191。求 $\displaystyle\int x\sqrt{1-x^2}\,\mathrm{d}x$。虽然式子里有 $\sqrt{1-x^2}$，但外面多了一个 $x$。取 $u = 1-x^2$，则
$$
\mathrm{d}u = -2x\,\mathrm{d}x \implies x\,\mathrm{d}x = -\frac{1}{2}\,\mathrm{d}u,
$$
原积分一步变成 $-\dfrac{1}{2}\displaystyle\int \sqrt{u}\,\mathrm{d}u = -\dfrac{1}{3}(1-x^2)^{3/2}+C$。若在 $-1<x<1$ 上取 $x=\sin t$、$-\pi/2<t<\pi/2$，则 $\cos t>0$，也能求出同一族原函数，但会化成 $\int \sin t\cos^2 t\,\mathrm{d}t$，后面仍要凑一次 $\mathrm{d}(\cos t)$ 再把 $\cos^3 t$ 换回 $(1-x^2)^{3/2}$，徒增两三步转化与回代。

### 示范例题

> **题源**　课本例 9，书 P.192  
> **题目**：求不定积分 $\displaystyle\int \frac{\mathrm{d}x}{x(1+2\ln x)}$。

- **题眼识别**：分母里嵌套着 $1+2\ln x$，而它旁边正好有一个 $\dfrac{1}{x}$；要知道 $(\ln x)' = \dfrac{1}{x}$，这正是内层导数现成的标志。
- **思路怎么来**：比起先令 $v=\ln x$ 再把 $1+2v$ 换元一次，直接把整个分母括号 $1+2\ln x$ 设为中间变量 $u$ 更利索——它的微分恰好能一步接住 $\dfrac{\mathrm{d}x}{x}$，把原积分送回基本公式 $\displaystyle\int \frac{\mathrm{d}u}{u} = \ln|u| + C$。
- **标准步骤**：
  先单写换元与微分等式：令 $u = 1 + 2\ln x$，则
  $$
  \mathrm{d}u = \frac{2}{x}\,\mathrm{d}x \implies \frac{\mathrm{d}x}{x} = \frac{1}{2}\,\mathrm{d}u.
  $$
  代入原积分：
  $$
  \begin{aligned}
  \int \frac{\mathrm{d}x}{x(1+2\ln x)} &= \frac{1}{2}\int \frac{\mathrm{d}u}{u} && \text{（整式彻底化为 } u \text{）} \\
  &= \frac{1}{2}\ln|u| + C && \text{（套基本积分表，勿漏绝对值）} \\
  &= \boxed{\frac{1}{2}\ln|1+2\ln x| + C}. && \text{（换回原变量 } x \text{）}
  \end{aligned}
  $$
- **自查与避坑**：
  1. **求导核对系数**：对结果求导得 $\dfrac{1}{2}\cdot\dfrac{1}{1+2\ln x}\cdot\dfrac{2}{x} = \dfrac{1}{x(1+2\ln x)}$，前面的 $\dfrac{1}{2}$ 与内层导数产生的 $2$ 恰好抵消。
  2. **核对定义域与分段常数**：原被积函数要求 $x>0$ 且 $1+2\ln x \ne 0$（即 $x \ne e^{-1/2}$），所以定义域被间断点切成 $(0, e^{-1/2})$ 与 $(e^{-1/2}, +\infty)$ 两段，**两段的常数可以独立选取**。写成 $C_1,C_2$ 表示全体原函数，$C_1=C_2$ 也是允许的一种取法。

> **本点红线与易错点**
> 1. **第一类换元允许内层不单调、允许 $\varphi'(x)$ 在个别点为零**：例如令 $u=x^2$，微分等式 $\mathrm{d}u=2x\,\mathrm{d}x$ 穿过 $x=0$ 依然成立，不需要拆区间。只有当你必须用反函数把 $x$ 反写成 $u$ 的函数时，才要选定单调分支。
> 2. **按真数符号写对数**。在 $g$ 可导且处处非零的每个区间上，$\displaystyle\int \frac{g'(x)}{g(x)}\,\mathrm{d}x=\ln|g(x)|+C$。若 $g>0$，可写 $\ln g+C$。若 $g<0$，可写 $\ln(-g)+C$。

---

## 二、三角函数的积分：奇偶分流与积化和差

### 题眼识别：三角积分为什么总让人绕晕？

三角恒等式太多，胡乱变形只会越变越长。其实抓住**“同角看奇偶，异角看和差”**这两句话，绝大多数三角积分在落笔前就能看清整条路线。

### 核心原理与分流策略

针对非负整数幂的同角乘积 $\displaystyle\int \sin^m x\cos^n x\,\mathrm{d}x$ 以及异角乘积，按下面三条路径分流：

1. **同角且至少有一个是奇次幂 → 拆出一个留作微分**  
   - **余弦是奇次幂**：拆出一个 $\cos x$ 凑 $\mathrm{d}(\sin x) = \cos x\,\mathrm{d}x$，剩下的偶数次余弦用 $\cos^2 x = 1-\sin^2 x$ 全部化成 $\sin x$ 的多项式。例如（**题源**　课本例 12，书 P.192），$\displaystyle\int \sin^2 x\cos^5 x\,\mathrm{d}x$，取 $u=\sin x$，余下的 $\cos^4 x = (1-u^2)^2$，整式化为
     $$
     \int u^2(1-u^2)^2\,\mathrm{d}u = \int (u^2 - 2u^4 + u^6)\,\mathrm{d}u = \frac{1}{3}\sin^3 x - \frac{2}{5}\sin^5 x + \frac{1}{7}\sin^7 x + C.
     $$
     如果反过来硬选 $u=\cos x$，剩下的 $\sin x$ 就得写成 $\pm\sqrt{1-u^2}$，平白引入根号和符号分段，虽然分段也能积，但运算量陡增。
   - **正弦是奇次幂**：同理拆出一个 $\sin x$ 凑 $-\mathrm{d}(\cos x)$，剩下的偶数次正弦全部换成 $1-\cos^2 x$。
2. **同角且两个幂都是偶数（双偶次幂）→ 降幂公式开路**  
   双偶次幂通常先用半角公式降幂。在 $\cos x\ne0$ 的区间上，令 $u=\tan x$ 也能化为有理函数积分。常用的降幂公式为
   $$
   \sin^2 x = \frac{1-\cos 2x}{2}, \qquad \cos^2 x = \frac{1+\cos 2x}{2}.
   $$
   如果同时有 $\sin^2 x$ 和 $\cos^2 x$，先配成 $\sin^2 x\cos^2 x = \dfrac{1}{4}\sin^2 2x$ 往往能少乘一次括号。
3. **两个角不同 → 积化和差变单角**  
   遇到 $\sin Ax\cos Bx$、$\cos Ax\cos Bx$、$\sin Ax\sin Bx$ 等异角乘积，先用积化和差拆成单角之和或差，例如
   $$
   \sin A\cos B = \frac{1}{2}\bigl[\sin(A+B) + \sin(A-B)\bigr], \qquad \cos A\cos B = \frac{1}{2}\bigl[\cos(A+B) + \cos(A-B)\bigr],
   $$
   所得各项逐项积分，若出现常数项，直接积分。

另有正切、正割的幂。**题源**　课本例 16，书 P.193。$\int\sec^6x\,\mathrm{d}x$ 可留出 $\sec^2x\,\mathrm{d}x=\mathrm{d}(\tan x)$。**题源**　课本例 17，书 P.193–194。$\int\tan^5x\sec^3x\,\mathrm{d}x$ 可留出 $\sec x\tan x\,\mathrm{d}x=\mathrm{d}(\sec x)$。两题的余因子都用 $\sec^2x=1+\tan^2x$ 改写。

### 示范例题

> **题源**　课本例 15，书 P.193  
> **题目**：求不定积分 $\displaystyle\int \sin^2 x\cos^4 x\,\mathrm{d}x$。

- **题眼识别**：同角 $\sin x$ 与 $\cos x$ 的幂次分别是 $2$ 和 $4$，属于典型的**双偶次幂**，拆谁都凑不出多项式微分，直接触发降幂思路。
- **思路怎么来**：这里有两条常见路子——
  - **路线 A（合二倍角＋积化和差）**：把 $\sin^2 x\cos^2 x$ 合成 $\dfrac{1}{4}\sin^2 2x = \dfrac{1}{8}(1-\cos 4x)$，再与剩下的 $\cos^2 x = \dfrac{1}{2}(1+\cos 2x)$ 相乘，展开后只有一个交叉项 $\cos 4x\cos 2x$，用一次积化和差就全部变成一次余弦，直接逐项积分。
  - **路线 B（课本原展开法）**：直接把三项都换成 $\cos 2x$，展开得 $\dfrac{1}{8}(1+\cos 2x-\cos^2 2x-\cos^3 2x)$，把奇次项 $(\cos 2x-\cos^3 2x)$ 凑 $\mathrm{d}(\sin 2x)$、偶次项 $(1-\cos^2 2x)$ 再降幂一次。  
  两条路都顺畅，路线 A 避免了再凑一次 $\sin^2 2x\,\mathrm{d}(\sin 2x)$，结果是纯余弦/正弦线性组合，结构极齐整。下面采用路线 A 演示：
- **标准步骤**：
  先化简被积函数：
  $$
  \begin{aligned}
  \sin^2 x\cos^4 x &= (\sin x\cos x)^2\cos^2 x = \frac{1}{4}\sin^2 2x \cdot \frac{1+\cos 2x}{2} \\
  &= \frac{1}{4}\cdot\frac{1-\cos 4x}{2}\cdot\frac{1+\cos 2x}{2} = \frac{1}{16}(1-\cos 4x)(1+\cos 2x) && \text{（降幂）} \\
  &= \frac{1}{16}\bigl(1 + \cos 2x - \cos 4x - \cos 4x\cos 2x\bigr) \\
  &= \frac{1}{16}\left[1 + \cos 2x - \cos 4x - \frac{1}{2}(\cos 6x + \cos 2x)\right] && \text{（积化和差）} \\
  &= \frac{1}{16}\left(1 + \frac{1}{2}\cos 2x - \cos 4x - \frac{1}{2}\cos 6x\right).
  \end{aligned}
  $$
  逐项积分（注意分别除以倍角系数 $2, 4, 6$）：
  $$
  \begin{aligned}
  \int \sin^2 x\cos^4 x\,\mathrm{d}x &= \frac{1}{16}\left(x + \frac{1}{2}\cdot\frac{\sin 2x}{2} - \frac{\sin 4x}{4} - \frac{1}{2}\cdot\frac{\sin 6x}{6}\right) + C \\
  &= \boxed{\frac{x}{16} + \frac{\sin 2x}{64} - \frac{\sin 4x}{64} - \frac{\sin 6x}{192} + C}.
  \end{aligned}
  $$
- **自查与避坑**：
  1. **常数项必出一次项**：降幂后展开式里有常数项 $\dfrac{1}{16}$，因此积分结果里**一定带一次项 $\dfrac{x}{16}$**；如果算完发现答案全是三角函数没有 $x$，说明前面降幂漏了常数 $1$。
  2. **与课本答案对照**：课本例 15 用路线 B 算出的形式是 $\dfrac{1}{48}\sin^3 2x + \dfrac{x}{16} - \dfrac{1}{64}\sin 4x + C$；利用三倍角公式 $\sin^3 2x = \dfrac{3\sin 2x - \sin 6x}{4}$ 展开，恰好等于 $\dfrac{\sin 2x}{64} - \dfrac{\sin 6x}{192}$，两者完全一致。

> **本点红线与易错点**
> 1. 凑 $\sin x\,\mathrm{d}x = -\mathrm{d}(\cos x)$ 时最容易丢掉负号；积分 $\cos kx$ 时最容易忘除系数 $k$。
> 2. 降幂公式别记反符号：$\sin^2 x$ 中间是**减号**，$\cos^2 x$ 中间是**加号**（代入 $x=0$ 一秒就能验出正误）。

---

## 三、第二类换元法：三角代换去根号

### 题眼识别：凑不动微分、根号又去不掉怎么办？

当被积式里出现 $\sqrt{a^2-x^2}$、$\sqrt{x^2+a^2}$ 或 $\sqrt{x^2-a^2}$，先检查能否直接套式。例如 $a>0$ 时，$\int\mathrm{d}x/\sqrt{a^2-x^2}$ 可令 $u=x/a$（**题源**　课本例 7，书 P.191）。若缩放之后仍须消去二次根式，可试三角代换。这时换个方向思考：既然根号讨厌“平方和/平方差”，那就反过来把 $x$ 设成一个三角函数，借用勾股恒等式把根号里的两项合并成一项完全平方，一举扒掉根号。

### 核心原理与严格条件

**定理 2（第二类换元法，书 P.195–196）**：在选定的 $t$ 区间上，设 $x = \psi(t)$ **单调、可导，且 $\psi'(t) \ne 0$**，其值域覆盖所考察的 $x$ 区间。若 $f\bigl(\psi(t)\bigr)\psi'(t)$ 具有原函数 $\Phi(t)$，则有换元公式
$$
\int f(x)\,\mathrm{d}x = \left[\int f\bigl(\psi(t)\bigr)\psi'(t)\,\mathrm{d}t\right]_{t=\psi^{-1}(x)} = \Phi\bigl(\psi^{-1}(x)\bigr) + C.
$$

为什么要硬性规定 $t$ 的取值区间？**选角的范围一举解决两个要命的问题**：
1. 决定把平方开出根号时取正号还是负号（保证根号开出来直接是正的，不留绝对值尾巴）；
2. 保证 $x=\psi(t)$ 严格单调，反函数 $t=\psi^{-1}(x)$ 唯一存在，算完积分才能顺顺利利换回 $x$。

### 三类根式的标准三角代换表（$a>0$）

| 根式类型与课本例号 | 所选代换与角的范围 | 借用的恒等式 | 根式化成 | $\mathrm{d}x$ 同步换成 |
|---|---|---|---|---|
| $\sqrt{a^2-x^2}$（例 21） | $x = a\sin t$，$-\dfrac{\pi}{2} < t < \dfrac{\pi}{2}$ | $1-\sin^2 t = \cos^2 t$ | $a\cos t$ | $a\cos t\,\mathrm{d}t$ |
| $\sqrt{x^2+a^2}$（例 22） | $x = a\tan t$，$-\dfrac{\pi}{2} < t < \dfrac{\pi}{2}$ | $1+\tan^2 t = \sec^2 t$ | $a\sec t$ | $a\sec^2 t\,\mathrm{d}t$ |
| $\sqrt{x^2-a^2}$（例 23） | $x>a$ 取 $x = a\sec t$；$x<-a$ 取 $x = -a\sec t$，均取 $0 < t < \dfrac{\pi}{2}$ | $\sec^2 t - 1 = \tan^2 t$ | $a\tan t$ | $\pm a\sec t\tan t\,\mathrm{d}t$ |

![三类二次根式的三角代换](figures/plot-1.png)

- （**题源**　课本例 22，书 P.197，$a>0$）$\displaystyle\int \frac{\mathrm{d}x}{\sqrt{x^2+a^2}}$ 经 $x=a\tan t$ 代换后，分子 $a\sec^2 t\,\mathrm{d}t$ 与分母 $a\sec t$ 约去，直接化为 $\displaystyle\int \sec t\,\mathrm{d}t = \ln|\sec t + \tan t| + C$，画辅助直角三角形回代即得公式 ㉓。
- （**题源**　课本例 23，书 P.197–198，$a>0$。负分支采用等价解法）$\displaystyle\int \frac{\mathrm{d}x}{\sqrt{x^2-a^2}}$ 的定义域分为 $x>a$ 和 $x<-a$ 两支。在正分支上化为 $\sec t\,\mathrm{d}t$；在负分支上取 $x=-a\sec t$（$0<t<\frac{\pi}{2}$），根式仍是正的 $a\tan t$，而 $\mathrm{d}x = -a\sec t\tan t\,\mathrm{d}t$，因此积分化为 $-\sec t\,\mathrm{d}t$——**负分支的负号来自 $\mathrm{d}x$**。记 $r=\sqrt{x^2-a^2}$。当 $x<-a$ 时，$(-x+r)(-x-r)=a^2$，故 $-\ln[(-x+r)/a]=\ln|x+r|-\ln a$。把常数并入 $C$ 即得公式 ㉔，两支的积分常数独立。

> **拓展对照（双曲代换）**：对 $\sqrt{x^2\pm a^2}$，课本 P.199–200 也给出双曲代换（如例 22 令 $x=a\operatorname{sh}t$，分子分母的 $a\operatorname{ch}t$ 直接全约掉，一步变成 $\int\mathrm{d}t$，省去记 $\int\sec t\,\mathrm{d}t$）。课本在此补入公式 ⑭ $\int\operatorname{sh}t\,\mathrm{d}t=\operatorname{ch}t+C$ 和 ⑮ $\int\operatorname{ch}t\,\mathrm{d}t=\operatorname{sh}t+C$（书 P.199–200）。

### 示范例题

> **题源**　课本例 21，书 P.196–197  
> **题目**：求不定积分 $\displaystyle\int \sqrt{a^2-x^2}\,\mathrm{d}x$（$a>0$）。

- **题眼识别**：被积函数就是孤零零一个 $\sqrt{a^2-x^2}$，外面没有 $x$ 因子可以凑 $\mathrm{d}(a^2-x^2)$，属于最标准的三角代换题型。
- **思路怎么来**：令 $x=a\sin t$（$-\frac{\pi}{2}<t<\frac{\pi}{2}$），既让 $\cos t>0$ 顺利去根号，又能唯一反解出 $t=\arcsin\frac{x}{a}$。  
  **几何直觉先行**：曲线 $y=\sqrt{a^2-x^2}$ 是半径为 $a$ 的上半圆。在 $0\le x\le a$ 上，从 $0$ 到 $x$ 的曲边梯形恰好可以切成两块——一块圆心角为 $t=\arcsin\frac{x}{a}$ 的**扇形**（面积 $\frac{1}{2}a^2 t$），加一块底为 $x$、高为 $\sqrt{a^2-x^2}$ 的**直角三角形**（面积 $\frac{1}{2}x\sqrt{a^2-x^2}$）。还没算完，你就已经预见了答案的两项结构！

![半圆下的面积怎样拆成两部分？](figures/plot-2.png)

- **标准步骤**：
  在 $|x|<a$ 上，令 $x = a\sin t$（$-\dfrac{\pi}{2} < t < \dfrac{\pi}{2}$），则 $\cos t > 0$，于是
  $$
  \sqrt{a^2-x^2} = a\cos t, \qquad \mathrm{d}x = a\cos t\,\mathrm{d}t.
  $$
  根式与微分各贡献一个 $a\cos t$，代入原积分并结合降幂公式：
  $$
  \begin{aligned}
  \int \sqrt{a^2-x^2}\,\mathrm{d}x &= \int (a\cos t)\cdot (a\cos t\,\mathrm{d}t) = a^2\int \cos^2 t\,\mathrm{d}t \\
  &= a^2\int \frac{1+\cos 2t}{2}\,\mathrm{d}t = \frac{a^2}{2}\left(t + \frac{\sin 2t}{2}\right) + C && \text{（降幂积分）} \\
  &= \frac{a^2}{2}(t + \sin t\cos t) + C. && \text{（展开二倍角方便回代）}
  \end{aligned}
  $$
  因为 $-\dfrac{\pi}{2} < t < \dfrac{\pi}{2}$，所以回代关系唯一确定：
  $$
  t = \arcsin\frac{x}{a}, \qquad \sin t = \frac{x}{a}, \qquad \cos t = \sqrt{1-\sin^2 t} = \frac{\sqrt{a^2-x^2}}{a}.
  $$
  代入整理得：
  $$
  \int \sqrt{a^2-x^2}\,\mathrm{d}x = \boxed{\frac{x}{2}\sqrt{a^2-x^2} + \frac{a^2}{2}\arcsin\frac{x}{a} + C}.
  $$
- **自查与避坑**：
  1. **变量统一核查**：换元写完第一行后，先扫一眼积分号末尾的微分是不是 $\mathrm{d}t$，再逐项检查被积式里是不是**全都是 $t$**（绝不能出现 $\int a\cos t\,\mathrm{d}x$ 这种漏换微分的混写）。
  2. **求导验算**：
     $$
     \left(\frac{x}{2}\sqrt{a^2-x^2} + \frac{a^2}{2}\arcsin\frac{x}{a}\right)' = \frac{1}{2}\sqrt{a^2-x^2} - \frac{x^2}{2\sqrt{a^2-x^2}} + \frac{a^2}{2\sqrt{a^2-x^2}} = \sqrt{a^2-x^2},
     $$
     完全吻合！

> **本点红线与易错点**
> 1. **根式所在的位置会改变定义域**：$\sqrt{a^2-x^2}$ 在端点 $x=\pm a$ 处有定义；一旦它掉进分母变成 $\dfrac{1}{\sqrt{a^2-x^2}}$，端点 $x=\pm a$ 必须排除（开区间 $|x|<a$）。
> 2. **开方先写绝对值，再用区间定号**：遇到 $\sqrt{v^2}$ 永远先在心里（或草稿上）写 $|v|$，再看所选的角区间是否保证 $v>0$，切忌直接把平方和根号一划了之。

---

## 四、倒代换与配方：化高次分母、平二次根式

### 题眼识别：什么时候不用标准三角代换，反而先“倒一下”或“配个方”？

1. **分母拖着 $x$ 的高次幂**（如 $x^2, x^3, x^4$ 乘上或配着二次根式）：硬做三角代换常常出现 $\dfrac{1}{\sin^4 t}$ 这种高次分母三角式；不妨试一试**倒代换 $t = \dfrac{1}{x}$**，配合 $\mathrm{d}x = -\dfrac{\mathrm{d}t}{t^2}$，先看换元后 $t$ 的幂次与根式能否约简，例 24 会留下因子 $|t|$。
2. **根号内或分母里的二次多项式带着一次项**（$Ax^2+Bx+C$ 且 $B\ne 0$）：一次项把标准的“平方和/平方差”藏起来了，先**配方平移**，立刻现出原形。

### 核心原理与教材典型入口

- **整体根式代换**　求 $\int \frac{\ln x}{x\sqrt{4+\ln x}}\,\mathrm{d}x$。取 $t=\sqrt{4+\ln x}>0$，则 $\ln x=t^2-4$，$\mathrm{d}x/x=2t\,\mathrm{d}t$。原积分化为 $2\int(t^2-4)\,\mathrm{d}t=\frac23t^3-8t+C$。回代得到 $\frac23(4+\ln x)^{3/2}-8\sqrt{4+\ln x}+C$，适用区间为 $x>e^{-4}$。
- **配方归标准型**（**题源**　课本例 26，书 P.201）。求 $\displaystyle\int \frac{\mathrm{d}x}{\sqrt{1+x-x^2}}$。先提负号把二次式配成完全平方：
  $$
  1 + x - x^2 = \frac{5}{4} - \left(x - \frac{1}{2}\right)^2 = \left(\frac{\sqrt{5}}{2}\right)^2 - \left(x - \frac{1}{2}\right)^2.
  $$
  令 $u = \dfrac{2x-1}{\sqrt{5}}$，则 $\dfrac{\mathrm{d}x}{\sqrt{1+x-x^2}}$ 恰好化为 $\dfrac{\mathrm{d}u}{\sqrt{1-u^2}}$，立刻得原函数
  $$
  \arcsin\frac{2x-1}{\sqrt{5}} + C \qquad \left(\text{适用区间：}|2x-1|<\sqrt{5}\right).
  $$
- **配方接三角代换消高次二次分母**（**题源**　课本例 27，书 P.201–202）。求 $\displaystyle\int \frac{x^3}{(x^2-2x+2)^2}\,\mathrm{d}x$。起点同样是配方：
  $$
  x^2 - 2x + 2 = (x-1)^2 + 1.
  $$
  再令 $x - 1 = \tan t$（$-\dfrac{\pi}{2}<t<\dfrac{\pi}{2}$），二次分母 $x^2-2x+2$ 就变成 $\sec^2 t$，且 $\mathrm{d}x = \sec^2 t\,\mathrm{d}t$ 还能直接约掉分母的一层 $\sec^2 t$。本节先稳稳掌握这个“配方＋代换”的入口，更系统的有理分式拆分将在 §4.4 展开。

### 示范例题

> **题源**　课本例 24，书 P.200  
> **题目**：求不定积分 $\displaystyle\int \frac{\sqrt{a^2-x^2}}{x^4}\,\mathrm{d}x$（$a \ne 0$）。

- **题眼识别**：分子是 $\sqrt{a^2-x^2}$，分母是高次幂 $x^4$（定义域是 $[-|a|,0)\cup(0,|a|]$。在两个开区间上求原函数，在 $x=\pm|a|$ 处被积函数的值均为 $0$），这是倒代换最经典的主场。
- **思路怎么来**：
  - **路线 A（倒代换 $t = 1/x$）**：把 $\dfrac{\mathrm{d}x}{x^4}$ 直接变成 $-t^2\,\mathrm{d}t$；同时根号里抽出的 $\dfrac{1}{|t|}$ 恰好与 $t^2$ 约成一次因子 $|t|$，所以在每个分支上，原积分化为 $-\operatorname{sgn}(t)\displaystyle\int t\sqrt{a^2t^2-1}\,\mathrm{d}t$，完全绕开三角函数与画三角形回代，而且对 $a>0$ 和 $a<0$ 一视同仁（式子里只出现 $a^2$）。
  - **路线 B（三角代换 $x=|a|\sin\theta$）**：取 $-\pi/2<\theta<\pi/2$ 且 $\theta\ne0$，此时 $\cos\theta>0$，会化成 $\dfrac{1}{a^2}\displaystyle\int \frac{\cos^2\theta}{\sin^4\theta}\,\mathrm{d}\theta = \dfrac{1}{a^2}\displaystyle\int \cot^2\theta\csc^2\theta\,\mathrm{d}\theta = -\dfrac{1}{3a^2}\cot^3\theta + C$，再换回 $\cot\theta = \dfrac{\sqrt{a^2-x^2}}{x}$ 也能得同一结果；只是多了一轮转 $\cot/\csc$ 和象限符号核对。下面采用更利落的路线 A：
- **标准步骤**：
  在 $(-|a|,0)$ 或 $(0,|a|)$ 上分别令 $t = \dfrac{1}{x}$（即 $x = \dfrac{1}{t}$），则 $\mathrm{d}x = -\dfrac{\mathrm{d}t}{t^2}$。  
  **最关键一步——开根号保留绝对值**（$\sqrt{t^2} = |t|$）：
  $$
  \sqrt{a^2-x^2} = \sqrt{a^2 - \frac{1}{t^2}} = \frac{\sqrt{a^2t^2-1}}{|t|}, \qquad \frac{\mathrm{d}x}{x^4} = t^4\left(-\frac{\mathrm{d}t}{t^2}\right) = -t^2\,\mathrm{d}t.
  $$
  因为 $\dfrac{t^2}{|t|} = |t|$，代入原积分得
  $$
  I = -\int |t|\sqrt{a^2t^2-1}\,\mathrm{d}t.
  $$
  在各自单个区间内，$t$ 的符号恒定，记常数 $s = \operatorname{sgn}t \in \{+1,-1\}$（即 $x>0$ 时 $s=1$，$x<0$ 时 $s=-1$），则 $|t| = st$。于是：
  $$
  \begin{aligned}
  I &= -s\int t\sqrt{a^2t^2-1}\,\mathrm{d}t \\
  &= -\frac{s}{2a^2}\int \sqrt{a^2t^2-1}\,\mathrm{d}(a^2t^2-1) && \text{（第一类换元凑微分）} \\
  &= -\frac{s}{3a^2}(a^2t^2-1)^{3/2} + C.
  \end{aligned}
  $$
  将 $t = \dfrac{1}{x}$ 换回原变量（注意 $\left(\dfrac{1}{x^2}\right)^{3/2} = \dfrac{1}{|x|^3}$，且 $\dfrac{s}{|x|^3} = \dfrac{1}{(s|x|)^3} = \dfrac{1}{x^3}$）：
  $$
  I = -\frac{s}{3a^2}\cdot\frac{(a^2-x^2)^{3/2}}{|x|^3} + C = \boxed{-\frac{(a^2-x^2)^{3/2}}{3a^2 x^3} + C}.
  $$
  同一个回代式同时适用于 $(-|a|,0)$ 和 $(0,|a|)$ 两个区间——分母的奇次幂 $x^3$ 已经自动把符号 $s$ 吸收进去了。
- **自查与避坑**：
  1. **防丢绝对值**：如果第一步偷懒写成 $\sqrt{a^2-\frac{1}{t^2}} = \frac{\sqrt{a^2t^2-1}}{t}$，在 $x<0$（$t<0$）一侧就会整体丢掉一个负号，算成 $+\frac{(a^2-x^2)^{3/2}}{3a^2 x^3}$ 而求导不符！
  2. **求导验算（正负区间通用）**：
     $$
     \left(-\frac{(a^2-x^2)^{3/2}}{3a^2 x^3}\right)' = -\frac{1}{3a^2}\cdot\frac{-3x^4\sqrt{a^2-x^2} - 3x^2(a^2-x^2)^{3/2}}{x^6} = \frac{x^2\sqrt{a^2-x^2}\bigl[x^2+(a^2-x^2)\bigr]}{a^2 x^6} = \frac{\sqrt{a^2-x^2}}{x^4}.
     $$
     在 $(-|a|,0)$ 与 $(0,|a|)$ 上都严格成立（两侧的积分常数 $C$ 各自独立）。

> **本点红线与易错点**
> 1. **负二次项系数先提负号再配方**：如 $1+x-x^2 = -(x^2-x)+1$，千万别在括号里加减常数时把外面的负号算反。
> 2. **收尾铁律——对只含原变量的答案求导**：不管中间做了几层换元，回代后应保留原积分变量、题设参数（如本题的 $a$）和积分常数，并在原定义域的每个连续区间上求导检查内层系数与符号是否完整还原。

---

## 总结｜考场一张纸收束

### ① 横向易混方法总对比表

| 易混对比（题眼长相差异） | 最优第一步 | 为什么这样选（本质与复杂度差异） |
|---|---|---|
| **$x\sqrt{a^2-x^2}$** vs **$\sqrt{a^2-x^2}$** | 前者先写 $\mathrm{d}(a^2-x^2)=-2x\,\mathrm{d}x$ 凑微分；后者设 $x=a\sin t$（$-\frac{\pi}{2}<t<\frac{\pi}{2}$） | 前者根号外已配齐内层导数因子，凑微分两步出答案（三角代换虽可行，但会多绕一轮凑微分和回代）；当 $a>0$ 时，后者可用上述三角代换消根号 |
| **$\mathrm{d}u/(a^2+u^2)$** 与 **$\mathrm{d}u/\sqrt{a^2+u^2}$**（$a>0$） | 前者通向反正切 $\dfrac{1}{a}\arctan\dfrac{u}{a}$；后者通向对数 $\ln\bigl(u+\sqrt{u^2+a^2}\bigr)$ | **先盯紧根号是否罩住整个分母**：没根号对应公式 ⑳（别漏前面的 $\frac{1}{a}$），有根号对应公式 ㉓（没有 $\frac{1}{a}$ 系数） |
| **$f'\bigl(g(x)\bigr)$** vs **$\bigl[f\bigl(g(x)\bigr)\bigr]'$** | 已知 $f'(g(x))=h(x)$ 时，可在 $g$ 的值域上把右端写成 $t=g(x)$ 的函数，再对 $t$ 积分 | $f'(g(x))$ 是导函数在 $g(x)$ 处的值。复合函数对 $x$ 的导数为 $f'(g(x))g'(x)$ |
| **$\sin^m x\cos^n x$ 含奇次幂** vs **双偶次幂** | 含奇次幂拆一个奇次因子凑微分；双偶次幂用 $\sin^2 x=\frac{1-\cos 2x}{2}$、$\cos^2 x=\frac{1+\cos 2x}{2}$ 降幂 | 奇次幂拆项后余下偶数次，可用 $\sin^2 x+\cos^2 x=1$ 变成整式；双偶次幂通常用降幂公式，可直接得到倍角三角函数的和 |

### ② 常用积分公式分层清单（公式 ⑯–㉔，书 P.200–201）

下表均取常数 $a>0$，右栏给出一个原函数，写不定积分结果时务必补上 $+C$。

#### 必须硬背（考场直接秒杀，高频出错点标红）

| 公式编号 | 被积函数 | 一个原函数 | 考场必盯细节 |
|---|---|---|---|
| **⑳** | $\dfrac{1}{u^2+a^2}$ | $\dfrac{1}{a}\arctan\dfrac{u}{a}$ | 千万别漏最前面的 **$\dfrac{1}{a}$** |
| **㉒** | $\dfrac{1}{\sqrt{a^2-u^2}}$（$\lvert u\rvert<a$） | $\arcsin\dfrac{u}{a}$ | 常数平方在前，前面**没有** $\dfrac{1}{a}$ |
| **㉓** | $\dfrac{1}{\sqrt{u^2+a^2}}$ | $\ln\!\left(u+\sqrt{u^2+a^2}\right)$ | 平方和在根号内，真数恒正可不写绝对值 |
| **㉔** | $\dfrac{1}{\sqrt{u^2-a^2}}$（$\lvert u\rvert>a$） | $\ln\left\lvert u+\sqrt{u^2-a^2}\right\rvert$ | 必须记住区间 $\lvert u\rvert>a$ 且**带绝对值** |

#### 3 秒现场推导（忘掉也不慌）

| 公式编号 | 被积函数 | 一个原函数 | 3 秒现场推导思路 |
|---|---|---|---|
| **⑯** | $\tan u$ | $-\ln\lvert\cos u\rvert$ | 切化弦 $\dfrac{\sin u}{\cos u}$，凑 $-\dfrac{\mathrm{d}(\cos u)}{\cos u}$ |
| **⑰** | $\cot u$ | $\ln\lvert\sin u\rvert$ | 切化弦 $\dfrac{\cos u}{\sin u}$，凑 $\dfrac{\mathrm{d}(\sin u)}{\sin u}$ |
| **⑱** | $\sec u$ | $\ln\lvert\sec u+\tan u\rvert$ | 分子分母同乘 $(\sec u+\tan u)$，构造分母的导数 $\mathrm{d}(\sec u+\tan u)$ |
| **⑲** | $\csc u$ | $\ln\lvert\csc u-\cot u\rvert$ | 分子分母同乘 $(\csc u-\cot u)$，构造分母的导数 $\mathrm{d}(\csc u-\cot u)$ |
| **㉑** | $\dfrac{1}{u^2-a^2}$（$u\ne \pm a$） | $\dfrac{1}{2a}\ln\left\lvert\dfrac{u-a}{u+a}\right\rvert$ | 裂项 $\dfrac{1}{2a}\left(\dfrac{1}{u-a}-\dfrac{1}{u+a}\right)$，或对右边求导反核系数 $\dfrac{1}{2a}$ |
