% ============================================================================
% edupi-handout.cls — Personal Guided Learning Sheet (导学案) Document Class
% Part of EduPi LaTeX Studio
% Options:
%   student (default) | teacher   — toggle blank student sheet vs teacher key
%   color   (default) | mono      — toggle ink-blue academic vs B&W eco-print
%   compact                       — tighter spacing to fit 2-page duplex A4
% ============================================================================
\NeedsTeXFormat{LaTeX2e}
\ProvidesClass{edupi-handout}[2026/12/03 v1.0 EduPi Guided Handout Class]

\newif\ifedupiteacher
\edupiteacherfalse
\newif\ifedupicompact
\edupicompactfalse
\newif\ifedupihandoutmono
\edupihandoutmonofalse

\DeclareOption{student}{\edupiteacherfalse}
\DeclareOption{teacher}{\edupiteachertrue}
\DeclareOption{color}{\edupihandoutmonofalse}
\DeclareOption{mono}{\edupihandoutmonotrue}
\DeclareOption{compact}{\edupicompacttrue}
\DeclareOption*{\PassOptionsToClass{\CurrentOption}{ctexart}}
\ProcessOptions\relax

% Allow command-line override from build_tex.py (\def\EduPiForceTeacher{1}, \def\EduPiForceMono{1})
\ifdefined\EduPiForceTeacher\edupiteachertrue\fi
\ifdefined\EduPiForceStudent\edupiteacherfalse\fi
\ifdefined\EduPiForceMono\edupihandoutmonotrue\fi
\ifdefined\EduPiForceColor\edupihandoutmonofalse\fi

\LoadClass[a4paper, zihao=5, UTF8, fontset=none]{ctexart}

% Core packages
\RequirePackage{geometry}
\RequirePackage{unicode-math}
\RequirePackage{edupi-common}
\RequirePackage[most]{tcolorbox}
\RequirePackage{fancyhdr}
\RequirePackage{lastpage}
\RequirePackage{enumitem}
\RequirePackage{tasks}
\RequirePackage{needspace}
\RequirePackage{xkeyval}
\RequirePackage{hyperref}

% Apply mono/color theme and fonts
\ifedupihandoutmono\edupiSetMono\else\edupiSetColor\fi
\edupiSetupFonts
\edupiSetupMathFont

% Page geometry (A4 portrait, generous writable width, clean binding margin)
\ifedupicompact
  \geometry{a4paper, top=16mm, bottom=16mm, left=16mm, right=16mm, headheight=13pt, headsep=5mm, footskip=8mm}
  \linespread{1.22}\selectfont
\else
  \geometry{a4paper, top=19mm, bottom=18mm, left=18mm, right=18mm, headheight=14pt, headsep=6mm, footskip=9mm}
  \linespread{1.32}\selectfont
\fi

\hypersetup{
  colorlinks=true,
  linkcolor=EduPrimary,
  urlcolor=EduAccent,
  pdfborder={0 0 0},
}

% List & multiple-choice spacing
\setlist[enumerate]{itemsep=3pt, parsep=0pt, topsep=4pt, leftmargin=2.1em}
\setlist[itemize]{itemsep=2.5pt, parsep=0pt, topsep=3pt, leftmargin=1.8em}
\settasks{
  label=\Alph*.,
  label-width=1.4em,
  item-indent=1.6em,
  column-sep=1em,
  after-item-skip=2pt,
  before-skip=3pt,
  after-skip=4pt,
}

% ----------------------------------------------------------------------------
% 1. Configurable Metadata (\edupisetup{...}) — every field optional!
% ----------------------------------------------------------------------------
\newcommand{\edupi@school}{}
\newcommand{\edupi@term}{}
\newcommand{\edupi@grade}{}
\newcommand{\edupi@subject}{数学}
\newcommand{\edupi@edition}{}
\newcommand{\edupi@chapter}{}
\newcommand{\edupi@lesson}{导学案标题}
\newcommand{\edupi@lessoncode}{}
\newcommand{\edupi@author}{}
\newcommand{\edupi@date}{}
\newif\ifedupi@studentbar
\edupi@studentbartrue

\define@key{edupihandout}{school}{\renewcommand{\edupi@school}{#1}}
\define@key{edupihandout}{term}{\renewcommand{\edupi@term}{#1}}
\define@key{edupihandout}{grade}{\renewcommand{\edupi@grade}{#1}}
\define@key{edupihandout}{subject}{\renewcommand{\edupi@subject}{#1}}
\define@key{edupihandout}{edition}{\renewcommand{\edupi@edition}{#1}}
\define@key{edupihandout}{chapter}{\renewcommand{\edupi@chapter}{#1}}
\define@key{edupihandout}{lesson}{\renewcommand{\edupi@lesson}{#1}}
\define@key{edupihandout}{lessoncode}{\renewcommand{\edupi@lessoncode}{#1}}
\define@key{edupihandout}{author}{\renewcommand{\edupi@author}{#1}}
\define@key{edupihandout}{date}{\renewcommand{\edupi@date}{#1}}
\define@key{edupihandout}{studentbar}[true]{%
  \ifstrequal{#1}{false}{\edupi@studentbarfalse}{\edupi@studentbartrue}%
}

\newcommand{\edupisetup}[1]{\setkeys{edupihandout}{#1}}

% Optional shared teacher profile loader (\edupiprofile{path/to/profile.tex})
\newcommand{\edupiprofile}[1]{\IfFileExists{#1}{\input{#1}}{}}

% ----------------------------------------------------------------------------
% 2. Running Header & Footer
% ----------------------------------------------------------------------------
\pagestyle{fancy}
\fancyhf{}
\renewcommand{\headrulewidth}{0.4pt}
\renewcommand{\headrule}{\hbox to\headwidth{\color{EduRule}\leaders\hrule height \headrulewidth\hfill}}
\renewcommand{\footrulewidth}{0pt}

\fancyhead[L]{\footnotesize\color{EduMuted}%
  \ifdefempty{\edupi@school}{}{\edupi@school\quad}%
  \ifdefempty{\edupi@grade}{}{\edupi@grade}%
  \ifdefempty{\edupi@subject}{}{\edupi@subject}%
  \ifdefempty{\edupi@edition}{}{（\edupi@edition）}%
}
\fancyhead[R]{\footnotesize%
  \ifedupiteacher
    \textcolor{EduAnswer}{\sffamily\bfseries 【教师解析版】}\quad
  \fi
  \textcolor{EduMuted}{\edupi@lesson}%
}
\fancyfoot[L]{\footnotesize\color{EduMuted}%
  \ifdefempty{\edupi@author}{}{\edupi@author\quad}%
  \ifdefempty{\edupi@date}{}{\edupi@date}%
}
\fancyfoot[R]{\footnotesize\color{EduMuted}第~\thepage~页\ 共~\pageref{LastPage}~页}

\fancypagestyle{firstpage}{%
  \fancyhf{}
  \renewcommand{\headrulewidth}{0pt}
  \fancyfoot[L]{\footnotesize\color{EduMuted}%
    \ifdefempty{\edupi@author}{}{\edupi@author\quad}%
    \ifdefempty{\edupi@date}{}{\edupi@date}%
  }
  \fancyfoot[R]{\footnotesize\color{EduMuted}第~\thepage~页\ 共~\pageref{LastPage}~页}
}

% ----------------------------------------------------------------------------
% 3. Handout Masthead (\makehandouthead)
% ----------------------------------------------------------------------------
\newcommand{\makehandouthead}{%
  \thispagestyle{firstpage}%
  \noindent
  \begin{minipage}{\linewidth}
    % Top metadata ribbon
    \begin{tikzpicture}
      \pgfmathsetlengthmacro{\headW}{\linewidth - 1pt}
      \node[anchor=west, inner sep=0pt, font=\footnotesize\sffamily, text=EduMuted] (metaL) at (0, 0) {%
        \ifdefempty{\edupi@school}{}{\edupi@school\ ·\ }%
        \ifdefempty{\edupi@term}{}{\edupi@term\ ·\ }%
        \ifdefempty{\edupi@grade}{}{\edupi@grade}%
        \ifdefempty{\edupi@subject}{}{\edupi@subject}%
        \ifdefempty{\edupi@edition}{}{（\edupi@edition）}%
      };
      \node[anchor=east, inner sep=0pt] (metaR) at (\headW, 0) {%
        \ifdefempty{\edupi@lessoncode}{}{%
          \tikz[baseline=(b.base)] \node[fill=EduTintStrong, text=EduPrimary, rounded corners=2pt,
            inner xsep=6pt, inner ysep=2pt, font=\footnotesize\sffamily\bfseries] (b) {\edupi@lessoncode};%
        }%
        \ifedupiteacher
          \hspace{4pt}\tikz[baseline=(t.base)] \node[fill=EduAnswer, text=white, rounded corners=2pt,
            inner xsep=6pt, inner ysep=2pt, font=\footnotesize\sffamily\bfseries] (t) {教师解析版};%
        \fi
      };
    \end{tikzpicture}
    \par\vspace{5pt}
    % Main title block
    \begin{center}
      \ifdefempty{\edupi@chapter}{}{%
        {\small\sffamily\color{EduAccent}\edupi@chapter}\\[3pt]%
      }%
      {\zihao{3}\sffamily\bfseries\color{EduPrimary}\edupi@lesson}%
    \end{center}
    \vspace{2pt}
    % Crisp double accent rule
    {\color{EduPrimary}\hrule height 1.4pt}\vspace{1.5pt}{\color{EduAccent!60}\hrule height 0.5pt}
    % Student info line (optional)
    \ifedupi@studentbar
      \vspace{6pt}
      \noindent\small\color{EduMuted}%
      \textbf{班级：}\underline{\hspace{2.3cm}}\hfill
      \textbf{姓名：}\underline{\hspace{2.6cm}}\hfill
      \textbf{学号：}\underline{\hspace{1.8cm}}\hfill
      \textbf{日期：}\underline{\hspace{2.2cm}}%
      \vspace{4pt}
    \fi
  \end{minipage}
  \par\vspace{6pt}
}

% ----------------------------------------------------------------------------
% 4. Signature Section Header (\handoutsec[badge]{title}[subtitle])
%    Directly inspired by and elevating the user's《2.1.3 数轴》reference style
% ----------------------------------------------------------------------------
\newcounter{handoutsecnum}
\NewDocumentCommand{\handoutsec}{o m o}{%
  \needspace{4\baselineskip}%
  \stepcounter{handoutsecnum}%
  \par\vspace{8pt}\noindent
  \begin{tikzpicture}
    \pgfmathsetlengthmacro{\secW}{\linewidth - 1pt}
    \node[fill=EduPrimary, text=EduBadgeText, rounded corners=2.5pt,
          inner xsep=6pt, inner ysep=2.5pt, font=\small\sffamily\bfseries, anchor=west]
      (badge) at (0, 0) {\IfNoValueTF{#1}{0\arabic{handoutsecnum}}{#1}};
    \node[anchor=west, font=\zihao{-4}\sffamily\bfseries, text=EduPrimary, inner sep=0pt]
      (title) at ([xshift=6pt]badge.east) {#2};
    \IfNoValueTF{#3}{}{%
      \node[anchor=west, font=\footnotesize\sffamily, text=EduMuted, inner sep=0pt]
        at ([xshift=8pt]title.east) {#3};
    }%
    \draw[draw=EduAccent, line width=0.85pt, densely dashed]
      (0, -11pt) -- (\secW, -11pt);
  \end{tikzpicture}%
  \par\vspace{4pt}%
}

% ----------------------------------------------------------------------------
% 5. Modular Pedagogical Boxes
% ----------------------------------------------------------------------------
% 5.1 Learning Goals (学习目标与重难点)
\newtcolorbox{learninggoals}[1][学习目标]{%
  enhanced,
  breakable,
  colback=EduTint,
  colframe=EduPrimary,
  boxrule=0pt,
  leftrule=3pt,
  arc=2pt,
  left=9pt, right=9pt, top=6pt, bottom=6pt,
  before skip=6pt, after skip=8pt,
  title={\sffamily\bfseries\color{EduPrimary}#1},
  attach title to upper={\par\vspace{2pt}},
  coltitle=EduPrimary,
}

% 5.2 Project-Based Learning / Scenario Table Box (项目式学习/情境任务)
% Matches the user's《校园穿梭巴士公交线路图》table with clean publishing aesthetics
\newenvironment{pblbox}[2][项目式学习]{%
  \par\vspace{4pt}\noindent
  {\sffamily\bfseries\color{EduPrimary}【#1】}\par\vspace{3pt}
  \noindent\renewcommand{\arraystretch}{1.35}%
  \tabularx{\linewidth}{|>{\centering\arraybackslash\sffamily\bfseries\color{EduPrimary}}m{2.2cm}|X|}
    \hline
    \rowcolor{EduTintStrong} 项目主题 & \centering\arraybackslash\textbf{\color{EduPrimary}#2} \\
    \hline
}{%
  \endtabularx%
  \par\vspace{6pt}%
}
\newcommand{\pblrow}[2]{#1 & #2 \\ \hline}

% 5.3 Inquiry / Activity Card (探究活动)
\newtcolorbox{explorebox}[1][探究活动]{%
  enhanced,
  breakable,
  colback=white,
  colframe=EduAccent!75,
  boxrule=0.7pt,
  arc=2.5pt,
  left=9pt, right=9pt, top=6pt, bottom=6pt,
  before skip=6pt, after skip=8pt,
  colbacktitle=EduTintStrong,
  coltitle=EduPrimary,
  fonttitle=\sffamily\bfseries\small,
  title={#1},
}

% 5.4 Concept / Core Summary Box (知识梳理 / 核心结论)
\newtcolorbox{conceptbox}[1][知识归纳]{%
  enhanced,
  colback=EduTint,
  colframe=EduPrimary,
  boxrule=0.6pt,
  leftrule=3.2pt,
  arc=2pt,
  left=9pt, right=9pt, top=6pt, bottom=6pt,
  before skip=6pt, after skip=8pt,
  coltitle=EduPrimary,
  fonttitle=\sffamily\bfseries\small,
  title={#1},
  attach title to upper={\par\vspace{3pt}},
}

% 5.5 Worked Example Box (典例精析)
\newcounter{edupiexample}
\newtcolorbox{examplebox}[2][典例]{%
  enhanced,
  breakable,
  colback=white,
  colframe=EduPrimary!65,
  boxrule=0.75pt,
  toprule=1.5pt,
  arc=2pt,
  left=9pt, right=9pt, top=6pt, bottom=6pt,
  before skip=7pt, after skip=8pt,
  fonttitle=\sffamily\bfseries\small,
  colbacktitle=EduTint,
  coltitle=EduPrimary,
  title={\refstepcounter{edupiexample}#1~\arabic{edupiexample}\ifstrempty{#2}{}{ \textbar\ #2}},
}

% Tier badge for differentiated practice (分层训练等级徽章)
\NewDocumentCommand{\tierlabel}{O{EduPrimary} m}{%
  \par\vspace{5pt}\noindent
  \tikz[baseline=(t.base)] \node[fill=#1, text=white, rounded corners=2pt,
    inner xsep=6pt, inner ysep=1.8pt, font=\footnotesize\sffamily\bfseries] (t) {#2};%
  \hspace{4pt}%
}
\newcommand{\tierbasic}{\tierlabel[EduPrimary]{A 层 · 基础巩固}}
\newcommand{\tierimprove}{\tierlabel[EduAccent]{B 层 · 能力提升}}
\newcommand{\tierchallenge}{\tierlabel[EduWarm]{C 层 · 思维拓展 / 链接中考}}

% Summary & Reflection Box (课堂小结)
\newtcolorbox{summarybox}[1][课堂小结与自我评价]{%
  enhanced,
  breakable,
  colback=EduTint!70,
  colframe=EduAccent,
  boxrule=0.65pt,
  arc=2.5pt,
  left=9pt, right=9pt, top=6pt, bottom=6pt,
  before skip=6pt, after skip=8pt,
  colbacktitle=EduPrimary,
  coltitle=white,
  fonttitle=\sffamily\bfseries\small,
  title={#1},
}

% Self-assessment checklist table safe inside breakable tcolorbox (课堂过关自评表)
\newenvironment{selfcheck}[1][本节课核心过关清单]{%
  \par\vspace{5pt}\noindent
  \renewcommand{\arraystretch}{1.3}%
  \begin{tabular}{@{}p{\dimexpr\linewidth-5.6cm\relax}ccc@{}}
    \toprule
    \textbf{\color{EduPrimary}#1} & \textbf{\color{EduPrimary}完全掌握} & \textbf{\color{EduPrimary}基本掌握} & \textbf{\color{EduPrimary}需补救} \\
    \midrule
}{%
    \bottomrule
  \end{tabular}%
  \par
}
\newcommand{\checkitem}[1]{#1 & \checkbox & \checkbox & \checkbox \\}

% Drawing Area Environment wrapper (作图区)
\NewDocumentCommand{\drawarea}{O{3.5cm} O{grid} m}{\edupiDrawBox[#1][#2]{#3}}

% ----------------------------------------------------------------------------
% 6. Student / Teacher Toggle Primitives (师生双版核心开关)
% ----------------------------------------------------------------------------
% 6.1 Smart Fill-in-the-blank: \hblank[width]{answer}
% In teacher mode, automatically expands beyond [width] if the answer is wider,
% so answers NEVER collide with adjacent punctuation or text.
\newsavebox{\edupi@blankbox}
\NewDocumentCommand{\hblank}{O{2.4cm} m}{%
  \ifedupiteacher
    \sbox{\edupi@blankbox}{\textcolor{EduAnswer}{\bfseries #2}}%
    \ifdim\wd\edupi@blankbox>\dimexpr#1-0.4em\relax
      \underline{\hspace{0.25em}\usebox{\edupi@blankbox}\hspace{0.25em}}%
    \else
      \underline{\makebox[#1][c]{\usebox{\edupi@blankbox}}}%
    \fi
  \else
    \underline{\hspace{#1}}%
  \fi
}

% 6.2 Inline multiple-choice parenthesis: \hchoice{A}
\NewDocumentCommand{\hchoice}{m}{%
  \hfill（%
  \ifedupiteacher
    \makebox[1.4em][c]{\textcolor{EduAnswer}{\bfseries #1}}%
  \else
    \hspace{1.4em}%
  \fi
  ）%
}

% 6.3 Solution / Answer Region:
%   \begin{hsolution}[3.2cm] ... \end{hsolution}
%   Student edition leaves writable vertical space (default 2.6cm; pass 0pt to hide);
%   Teacher edition prints crisp red/dark解析 box.
\NewDocumentEnvironment{hsolution}{O{2.6cm} +b}{%
  \ifedupiteacher
    \par\vspace{3pt}
    \begin{tcolorbox}[
      enhanced, breakable,
      colback=EduAnswerTint, colframe=EduAnswer!75,
      boxrule=0.45pt, leftrule=2.4pt, arc=1.5pt,
      left=7pt, right=7pt, top=4pt, bottom=4pt,
      before skip=3pt, after skip=4pt,
    ]
      {\sffamily\bfseries\footnotesize\color{EduAnswer}【解析与参考答案】}\par\vspace{1.5pt}%
      \small\color{EduAnswer!90!black}#2%
    \end{tcolorbox}
  \else
    \ifdim#1>0pt
      \par\vspace{#1}%
    \fi
  \fi
}{}

% 6.4 Teacher-Only Pedagogical Hint (仅教师版可见：教法追问、易错预警、耗时提示)
\NewDocumentEnvironment{teacherhint}{O{教法与学情提示} +b}{%
  \ifedupiteacher
    \par\vspace{3pt}
    \begin{tcolorbox}[
      enhanced, breakable,
      colback=EduWarmTint, colframe=EduWarm!80,
      boxrule=0.45pt, leftrule=2.4pt, arc=1.5pt,
      left=7pt, right=7pt, top=4pt, bottom=4pt,
      before skip=3pt, after skip=5pt,
    ]
      {\sffamily\bfseries\footnotesize\color{EduWarm}【#1】}\ #2%
    \end{tcolorbox}
  \fi
}{}

\endinput
