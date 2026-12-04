% ============================================================================
% edupi-lessonplan.cls — Publication-Grade Teacher Lesson Plan (教学设计 / 教案)
% Shares edupi-common.sty visual identity with edupi-handout & edupi-exam.
% Options:
%   color (default) | mono  — ink-blue teaching edition vs B&W eco-print
% ============================================================================
\NeedsTeXFormat{LaTeX2e}
\ProvidesClass{edupi-lessonplan}[2026/12/04 v1.0 EduPi Lesson Plan Class]

\newif\ifedupilpmono
\edupilpmonofalse
\DeclareOption{color}{\edupilpmonofalse}
\DeclareOption{mono}{\edupilpmonotrue}
\DeclareOption*{\PassOptionsToClass{\CurrentOption}{ctexart}}
\ProcessOptions\relax

\ifdefined\EduPiForceMono\edupilpmonotrue\fi
\ifdefined\EduPiForceColor\edupilpmonofalse\fi

\LoadClass[a4paper, zihao=5, UTF8, fontset=none]{ctexart}

\RequirePackage{geometry}
\RequirePackage{unicode-math}
\RequirePackage{edupi-common}
\RequirePackage[most]{tcolorbox}
\RequirePackage{fancyhdr}
\RequirePackage{lastpage}
\RequirePackage{enumitem}
\RequirePackage{needspace}
\RequirePackage{xkeyval}
\RequirePackage{hyperref}

\ifedupilpmono\edupiSetMono\else\edupiSetColor\fi
\edupiSetupFonts
\edupiSetupMathFont

\geometry{a4paper, top=18mm, bottom=18mm, left=17mm, right=17mm, headheight=14pt, headsep=6mm, footskip=9mm}
\linespread{1.3}\selectfont

\hypersetup{colorlinks=true, linkcolor=EduPrimary, urlcolor=EduAccent, pdfborder={0 0 0}}
\setlist[enumerate]{itemsep=2.5pt, parsep=0pt, topsep=3pt, leftmargin=1.9em}
\setlist[itemize]{itemsep=2pt, parsep=0pt, topsep=2.5pt, leftmargin=1.6em}

% ----------------------------------------------------------------------------
% 1. Lesson Metadata (\lpmeta{...})
% ----------------------------------------------------------------------------
\newcommand{\lp@school}{}
\newcommand{\lp@term}{}
\newcommand{\lp@grade}{}
\newcommand{\lp@subject}{数学}
\newcommand{\lp@edition}{}
\newcommand{\lp@chapter}{}
\newcommand{\lp@lesson}{课时教学设计}
\newcommand{\lp@lessontype}{新授课}
\newcommand{\lp@duration}{40}
\newcommand{\lp@class}{}
\newcommand{\lp@author}{}
\newcommand{\lp@date}{}

\define@key{edupilp}{school}{\renewcommand{\lp@school}{#1}}
\define@key{edupilp}{term}{\renewcommand{\lp@term}{#1}}
\define@key{edupilp}{grade}{\renewcommand{\lp@grade}{#1}}
\define@key{edupilp}{subject}{\renewcommand{\lp@subject}{#1}}
\define@key{edupilp}{edition}{\renewcommand{\lp@edition}{#1}}
\define@key{edupilp}{chapter}{\renewcommand{\lp@chapter}{#1}}
\define@key{edupilp}{lesson}{\renewcommand{\lp@lesson}{#1}}
\define@key{edupilp}{lessontype}{\renewcommand{\lp@lessontype}{#1}}
\define@key{edupilp}{duration}{\renewcommand{\lp@duration}{#1}}
\define@key{edupilp}{class}{\renewcommand{\lp@class}{#1}}
\define@key{edupilp}{author}{\renewcommand{\lp@author}{#1}}
\define@key{edupilp}{date}{\renewcommand{\lp@date}{#1}}

\newcommand{\lpmeta}[1]{\setkeys{edupilp}{#1}}
\newcommand{\edupiprofile}[1]{\IfFileExists{#1}{\input{#1}}{}}

% ----------------------------------------------------------------------------
% 2. Running Header & Footer
% ----------------------------------------------------------------------------
\pagestyle{fancy}
\fancyhf{}
\renewcommand{\headrulewidth}{0.4pt}
\renewcommand{\headrule}{\hbox to\headwidth{\color{EduRule}\leaders\hrule height \headrulewidth\hfill}}
\fancyhead[L]{\footnotesize\color{EduMuted}%
  \ifdefempty{\lp@school}{}{\lp@school\quad}%
  \lp@grade\lp@subject\ifdefempty{\lp@edition}{}{（\lp@edition）}%
}
\fancyhead[R]{\footnotesize\color{EduMuted}教学设计 · \lp@lesson}
\fancyfoot[L]{\footnotesize\color{EduMuted}\ifdefempty{\lp@author}{}{\lp@author\quad}\ifdefempty{\lp@date}{}{\lp@date}}
\fancyfoot[R]{\footnotesize\color{EduMuted}第~\thepage~页\ 共~\pageref{LastPage}~页}

\fancypagestyle{firstpage}{%
  \fancyhf{}
  \renewcommand{\headrulewidth}{0pt}
  \fancyfoot[L]{\footnotesize\color{EduMuted}\ifdefempty{\lp@author}{}{\lp@author\quad}\ifdefempty{\lp@date}{}{\lp@date}}
  \fancyfoot[R]{\footnotesize\color{EduMuted}第~\thepage~页\ 共~\pageref{LastPage}~页}
}

% ----------------------------------------------------------------------------
% 3. Masthead (\makelphead)
% ----------------------------------------------------------------------------
\newcommand{\makelphead}{%
  \thispagestyle{firstpage}%
  \noindent
  \begin{minipage}{\linewidth}
    \begin{tikzpicture}
      \pgfmathsetlengthmacro{\headW}{\linewidth - 1pt}
      \node[anchor=west, inner sep=0pt, font=\footnotesize\sffamily, text=EduMuted] at (0,0) {%
        \ifdefempty{\lp@school}{}{\lp@school\ ·\ }%
        \ifdefempty{\lp@term}{}{\lp@term\ ·\ }%
        \lp@grade\lp@subject\ifdefempty{\lp@edition}{}{（\lp@edition）}%
      };
      \node[anchor=east, inner sep=0pt] at (\headW,0) {%
        \tikz[baseline=(b.base)] \node[fill=EduPrimary, text=white, rounded corners=2pt,
          inner xsep=6pt, inner ysep=2pt, font=\footnotesize\sffamily\bfseries] (b) {\lp@lessontype\ ·\ \lp@duration~分钟};%
      };
    \end{tikzpicture}
    \par\vspace{5pt}
    \begin{center}
      \ifdefempty{\lp@chapter}{}{{\small\sffamily\color{EduAccent}\lp@chapter}\\[2pt]}%
      {\zihao{3}\sffamily\bfseries\color{EduPrimary}《\lp@lesson》教学设计}%
    \end{center}
    \vspace{2pt}
    {\color{EduPrimary}\hrule height 1.4pt}\vspace{1.5pt}{\color{EduAccent!60}\hrule height 0.5pt}
    \vspace{6pt}
    \renewcommand{\arraystretch}{1.28}\small
    \begin{tabularx}{\linewidth}{|>{\sffamily\bfseries\color{EduPrimary}}l|X|>{\sffamily\bfseries\color{EduPrimary}}l|X|}
      \hline
      \cellcolor{EduTint}授课班级 & \ifdefempty{\lp@class}{七年级（\hspace{1.2em}）班}{\lp@class} &
      \cellcolor{EduTint}教材版本 & \lp@grade\lp@subject\ifdefempty{\lp@edition}{}{（\lp@edition）} \\
      \hline
      \cellcolor{EduTint}课型 / 时长 & \lp@lessontype\ / \lp@duration~分钟 &
      \cellcolor{EduTint}备课教师 & \ifdefempty{\lp@author}{备课组}{\lp@author}\ifdefempty{\lp@date}{}{（\lp@date）} \\
      \hline
    \end{tabularx}
  \end{minipage}
  \par\vspace{7pt}
}

% ----------------------------------------------------------------------------
% 4. Section Header (\lpsec[01]{标题}[说明])
% ----------------------------------------------------------------------------
\newcounter{lpsecnum}
\NewDocumentCommand{\lpsec}{o m o}{%
  \needspace{4\baselineskip}%
  \stepcounter{lpsecnum}%
  \par\vspace{8pt}\noindent
  \begin{tikzpicture}
    \pgfmathsetlengthmacro{\secW}{\linewidth - 1pt}
    \node[fill=EduPrimary, text=EduBadgeText, rounded corners=2.5pt,
          inner xsep=6pt, inner ysep=2.5pt, font=\small\sffamily\bfseries, anchor=west]
      (badge) at (0,0) {\IfNoValueTF{#1}{0\arabic{lpsecnum}}{#1}};
    \node[anchor=west, font=\zihao{-4}\sffamily\bfseries, text=EduPrimary, inner sep=0pt]
      (title) at ([xshift=6pt]badge.east) {#2};
    \IfNoValueTF{#3}{}{%
      \node[anchor=west, font=\footnotesize\sffamily, text=EduMuted, inner sep=0pt]
        at ([xshift=8pt]title.east) {#3};
    }%
    \draw[draw=EduAccent, line width=0.85pt, densely dashed] (0,-11pt) -- (\secW,-11pt);
  \end{tikzpicture}%
  \par\vspace{4pt}%
}

% ----------------------------------------------------------------------------
% 5. Structured Lesson Plan Blocks
% ----------------------------------------------------------------------------
\newtcolorbox{lpbox}[1][核心分析]{%
  enhanced, breakable,
  colback=EduTint, colframe=EduPrimary,
  boxrule=0pt, leftrule=3pt, arc=2pt,
  left=9pt, right=9pt, top=6pt, bottom=6pt,
  before skip=5pt, after skip=7pt,
  title={\sffamily\bfseries\color{EduPrimary}#1},
  attach title to upper={\par\vspace{2pt}},
}

% Teaching Stage Card (教学环节卡 — 自动记录分钟数供脚本核验)
% Usage:
%   \begin{lpstage}{情境激活}{5}{从校园巴士实例引出三要素}
%     \stageflow{教师出示素材……学生动手画……}
%     \stagescaffold{预设错答：……\\追问：“……”}
%   \end{lpstage}
\newcounter{lpstagenum}
\NewDocumentEnvironment{lpstage}{m m m}{%
  \stepcounter{lpstagenum}%
  \begin{tcolorbox}[
    enhanced,
    colback=white, colframe=EduPrimary!55,
    boxrule=0.65pt, toprule=1.5pt, arc=2pt,
    colbacktitle=EduTintStrong, coltitle=EduPrimary,
    fonttitle=\sffamily\bfseries\small,
    title={环节 \arabic{lpstagenum} · #1 \hfill {\color{EduAccent}\textbf{#2 分钟}}},
    left=8pt, right=8pt, top=6pt, bottom=6pt,
    before skip=6pt, after skip=6pt,
  ]
  \ifstrempty{#3}{}{{\footnotesize\color{EduMuted}\sffamily\textbf{设计意图：}#3}\par\vspace{4pt}{\color{EduRule}\hrule height 0.4pt}\vspace{5pt}}%
}{%
  \end{tcolorbox}%
}

\NewDocumentCommand{\stageflow}{+m}{%
  {\sffamily\bfseries\footnotesize\color{EduPrimary}【课堂推进与学生活动】}\par\vspace{2pt}#1\par\vspace{5pt}%
}

\NewDocumentCommand{\stagescaffold}{+m}{%
  \begin{tcolorbox}[
    enhanced, breakable,
    colback=EduWarmTint, colframe=EduWarm!75,
    boxrule=0.4pt, leftrule=2.4pt, arc=1.5pt,
    left=7pt, right=7pt, top=4pt, bottom=4pt,
    before skip=2pt, after skip=2pt,
  ]
    {\sffamily\bfseries\footnotesize\color{EduWarm}【预设错答与追问支架】}\par\vspace{1.5pt}\small #1
  \end{tcolorbox}
}

% Side-by-side Visual Blackboard Layout (左右主副板视觉板书区)
% Usage: \blackboard{主板内容}{副板内容}
\NewDocumentCommand{\blackboard}{+m +m}{%
  \par\vspace{4pt}\noindent
  \begin{tcolorbox}[
    enhanced,
    colback=EduTint!60, colframe=EduPrimary,
    boxrule=0.9pt, arc=3pt,
    sidebyside, sidebyside align=top,
    lefthand ratio=0.58,
    segmentation style={dashed, EduAccent, line width=0.8pt},
    left=8pt, right=8pt, top=7pt, bottom=7pt,
    title={\sffamily\bfseries\small 板书设计（左：主板常驻核心 \textbar\ 右：副板动态错例与草图）},
    colbacktitle=EduPrimary, coltitle=white,
  ]
    {\sffamily\bfseries\footnotesize\color{EduPrimary}【主板 · 常驻留存】}\par\vspace{3pt}
    \small #1
    \tcblower
    {\sffamily\bfseries\footnotesize\color{EduAccent}【副板 · 动态演算与错例】}\par\vspace{3pt}
    \small #2
  \end{tcolorbox}
  \par\vspace{4pt}
}

% Tiered Homework Card (A/B/C 分层任务)
\newtcolorbox{tierhomework}[1][差异化教学与分层课后任务]{%
  enhanced, breakable,
  colback=white, colframe=EduAccent!80,
  boxrule=0.65pt, arc=2pt,
  colbacktitle=EduTintStrong, coltitle=EduPrimary,
  fonttitle=\sffamily\bfseries\small,
  title={#1},
  left=9pt, right=9pt, top=6pt, bottom=6pt,
  before skip=5pt, after skip=7pt,
}

% Post-lesson Reflection Box (课后反思手写区)
\NewDocumentCommand{\reflectionbox}{O{3.2cm}}{%
  \par\vspace{4pt}\noindent
  \begin{tcolorbox}[
    enhanced,
    colback=white, colframe=EduRule,
    boxrule=0.65pt, arc=2pt,
    colbacktitle=EduTint, coltitle=EduPrimary,
    fonttitle=\sffamily\bfseries\small,
    title={课后教学反思（成功之处 / 课堂生成 / 下次改进）},
    left=8pt, right=8pt, top=6pt, bottom=6pt,
  ]
    \vspace{#1}
  \end{tcolorbox}
}

\endinput
