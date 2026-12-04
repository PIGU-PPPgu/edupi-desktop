% ============================================================================
% edupi-exam.cls — Personal Exam & Weekly Quiz Document Class (试卷 / 小测)
% Built on top of exam-zh v0.2.1 (TeX Live 2024) + EduPi LaTeX Studio
% Options:
%   a3 (default) | a4           — A3 two-column formal exam vs A4 single-column quiz
%   student (default) | teacher — hide vs show answers, step scores & blueprint
%   color (default) | mono      — ink-blue/red teaching edition vs B&W eco-print
%   sealline | nosealline       — force binding seal-line on/off (default: on for a3, off for a4)
%   answersend                  — move solutions to end (teacher mode only)
% ============================================================================
\NeedsTeXFormat{LaTeX2e}
\ProvidesClass{edupi-exam}[2026/12/03 v1.0 EduPi Exam Paper Class]

\newif\ifedupiexamathree
\edupiexamathreetrue
\newif\ifedupiexamteacher
\edupiexamteacherfalse
\newif\ifedupiexammono
\edupiexammonofalse
\newif\ifedupiexamsealset
\edupiexamsealsetfalse
\newif\ifedupiexamseal
\edupiexamsealtrue
\newif\ifedupiexamansend
\edupiexamansendfalse

\DeclareOption{a3}{\edupiexamathreetrue}
\DeclareOption{a4}{\edupiexamathreefalse}
\DeclareOption{student}{\edupiexamteacherfalse}
\DeclareOption{teacher}{\edupiexamteachertrue}
\DeclareOption{color}{\edupiexammonofalse}
\DeclareOption{mono}{\edupiexammonotrue}
\DeclareOption{sealline}{\edupiexamsealsettrue\edupiexamsealtrue}
\DeclareOption{nosealline}{\edupiexamsealsettrue\edupiexamsealfalse}
\DeclareOption{answersend}{\edupiexamansendtrue}
\DeclareOption*{\PassOptionsToClass{\CurrentOption}{exam-zh}}
\ProcessOptions\relax

% Command-line overrides from build_tex.py
\ifdefined\EduPiForceTeacher\edupiexamteachertrue\fi
\ifdefined\EduPiForceStudent\edupiexamteacherfalse\fi
\ifdefined\EduPiForceMono\edupiexammonotrue\fi
\ifdefined\EduPiForceColor\edupiexammonofalse\fi
\ifdefined\EduPiForceAThree\edupiexamathreetrue\fi
\ifdefined\EduPiForceAFour\edupiexamathreefalse\fi

% Default sealline behavior: ON for A3 formal exam, OFF for A4 quiz unless overridden
\ifedupiexamsealset\else
  \ifedupiexamathree\edupiexamsealtrue\else\edupiexamsealfalse\fi
\fi

\LoadClass[fontset=none]{exam-zh}

\RequirePackage{xkeyval}
\RequirePackage{edupi-common}

% Apply color/mono palette & unified fonts
\ifedupiexammono\edupiSetMono\else\edupiSetColor\fi
\edupiSetupFonts
\IfFontExistsTF{STIX2Math.otf}{%
  \examsetup{
    font      = none,
    math-font = stix,
  }%
}{%
  \examsetup{
    font      = none,
    math-font = none,
  }%
  \RequirePackage{unicode-math}%
  \edupiSetupMathFont
}

% Configure page size & sealline cleanly through exam-zh
\ifedupiexamathree
  \examsetup{
    page = {
      size             = a3paper,
      foot-type        = separate,
      show-columnline  = true,
      columnline-width = 0.45pt,
    },
  }
\else
  \examsetup{
    page = {
      size      = a4paper,
      foot-type = common,
    },
  }
\fi

% Helper to format sealline items cleanly via expl3 with handwriting underlines
\ExplSyntaxOn
\clist_new:N \l__edupi_seal_items_clist
\NewDocumentCommand{\edupiSetSealInfo}{m}{
  \clist_clear:N \l__edupi_seal_items_clist
  \clist_map_inline:nn {#1} {
    \clist_put_right:Nn \l__edupi_seal_items_clist { {\kaishu ##1}：{\underline{\hspace*{6.5em}}} }
  }
  \exp_args:Nnx \keys_set:nn { exam-zh / sealline } {
    odd-info-content = { \exp_not:V \l__edupi_seal_items_clist }
  }
}
\ExplSyntaxOff

\ifedupiexamseal
  \examsetup{
    sealline = {
      show               = true,
      scope              = oddpage,
      circle-show        = true,
      line-type          = loosely-dashed,
      text               = {密封线内请勿答题},
      odd-info-seperator = \hspace*{2.2em},
      odd-info-content   = {
        {\kaishu 班级}：{\underline{\hspace*{6.5em}}},
        {\kaishu 姓名}：{\underline{\hspace*{6.5em}}},
        {\kaishu 学号}：{\underline{\hspace*{6.5em}}},
        {\kaishu 座号}：{\underline{\hspace*{5.5em}}}
      },
    },
  }
\else
  \examsetup{
    sealline = { show = false },
  }
\fi

% Slightly tighter vertical margins on A4 quizzes so 1-page quizzes fit cleanly
\ifedupiexamathree\else
  \AtBeginDocument{\newgeometry{paper=a4paper, top=17mm, bottom=17mm, left=19mm, right=19mm, headheight=12pt, footskip=9mm}}
\fi

% Configure student vs teacher mode
\ifedupiexamteacher
  \ifedupiexamansend
    \examsetup{
      question = { show-answer = true },
      paren    = { show-answer = true, text-color = EduAnswer },
      fillin   = { show-answer = true, text-color = EduAnswer, no-answer-type = none },
      solution = {
        show-solution = show-move,
        text-color    = EduAnswer,
        label-content = {解答},
        score-format  = \color{EduAnswer}\bfseries,
      },
    }
  \else
    \examsetup{
      question = { show-answer = true },
      paren    = { show-answer = true, text-color = EduAnswer },
      fillin   = { show-answer = true, text-color = EduAnswer, no-answer-type = none },
      solution = {
        show-solution = show-stay,
        text-color    = EduAnswer,
        label-content = {解答},
        score-format  = \color{EduAnswer}\bfseries,
      },
    }
  \fi
\else
  \examsetup{
    question = { show-answer = false },
    paren    = { show-answer = false },
    fillin   = { show-answer = false, no-answer-type = none, width = 3.6em },
    solution = {
      show-solution = hide,
      blank-type    = none,
    },
  }
\fi

% ----------------------------------------------------------------------------
% 1. Configurable Metadata (\exammeta{...})
% ----------------------------------------------------------------------------
\newcommand{\exam@school}{}
\newcommand{\exam@term}{}
\newcommand{\exam@title}{单元测试卷}
\newcommand{\exam@subtitle}{}
\newcommand{\exam@subject}{数学}
\newcommand{\exam@grade}{}
\newcommand{\exam@duration}{90}
\newcommand{\exam@totalscore}{100}
\newcommand{\exam@author}{}
\newcommand{\exam@date}{}
\newcommand{\exam@notice}{%
  1.~本试卷满分~\exam@totalscore~分，考试时间~\exam@duration~分钟．\par
  2.~答题前，请将班级、姓名、考号填写清楚；字迹工整，卷面整洁．\par
  3.~解答题请写出必要的文字说明、证明过程或演算步骤．%
}
\newif\ifexam@showscoretable
\exam@showscoretablefalse
\newif\ifexam@shownotice
\exam@shownoticetrue

\define@key{edupiexam}{school}{\renewcommand{\exam@school}{#1}}
\define@key{edupiexam}{term}{\renewcommand{\exam@term}{#1}}
\define@key{edupiexam}{title}{\renewcommand{\exam@title}{#1}}
\define@key{edupiexam}{subtitle}{\renewcommand{\exam@subtitle}{#1}}
\define@key{edupiexam}{subject}{\renewcommand{\exam@subject}{#1}}
\define@key{edupiexam}{grade}{\renewcommand{\exam@grade}{#1}}
\define@key{edupiexam}{duration}{\renewcommand{\exam@duration}{#1}}
\define@key{edupiexam}{totalscore}{\renewcommand{\exam@totalscore}{#1}}
\define@key{edupiexam}{author}{\renewcommand{\exam@author}{#1}}
\define@key{edupiexam}{date}{\renewcommand{\exam@date}{#1}}
\define@key{edupiexam}{notice}{\renewcommand{\exam@notice}{#1}}
\define@key{edupiexam}{sealinfo}{\edupiSetSealInfo{#1}}
\define@key{edupiexam}{scoretable}[true]{%
  \ifstrequal{#1}{true}{\exam@showscoretabletrue}{\exam@showscoretablefalse}%
}
\define@key{edupiexam}{shownotice}[true]{%
  \ifstrequal{#1}{false}{\exam@shownoticefalse}{\exam@shownoticetrue}%
}

\newcommand{\exammeta}[1]{%
  \setkeys{edupiexam}{#1}%
  \edef\@edupi@foot{\exam@grade\exam@subject 试题\quad 第;页（共~;页）}%
  \expandafter\examsetup\expandafter{\expandafter p\expandafter a\expandafter g\expandafter e\expandafter =\expandafter {\expandafter f\expandafter o\expandafter o\expandafter t\expandafter -\expandafter c\expandafter o\expandafter n\expandafter t\expandafter e\expandafter n\expandafter t\expandafter =\expandafter {\@edupi@foot}}}%
}

\newcommand{\edupiprofile}[1]{\IfFileExists{#1}{\input{#1}}{}}

% ----------------------------------------------------------------------------
% 2. Exam Paper Masthead (\makeexamhead)
% ----------------------------------------------------------------------------
\newcommand{\makeexamhead}{%
  \begin{center}
    \ifdefempty{\exam@school}{}{%
      {\small\sffamily\color{EduMuted}\exam@school\ifdefempty{\exam@term}{}{ \textbar\ \exam@term}}\\[3pt]%
    }%
    {\zihao{3}\sffamily\bfseries\color{EduPrimary}\exam@title}%
    \ifedupiexamteacher
      \hspace{6pt}\tikz[baseline=(b.base)] \node[fill=EduAnswer, text=white, rounded corners=2pt,
        inner xsep=5pt, inner ysep=1.5pt, font=\footnotesize\sffamily\bfseries] (b) {教师解析版};%
    \fi
    \\[3pt]
    \ifdefempty{\exam@subtitle}{}{%
      {\zihao{-4}\sffamily\color{EduAccent}\exam@subtitle}\\[3pt]%
    }%
    {\footnotesize\color{EduMuted}%
      \ifdefempty{\exam@grade}{}{\exam@grade\ ·\ }%
      \exam@subject%
      \ifdefempty{\exam@totalscore}{}{\ ·\ 满分~\exam@totalscore~分}%
      \ifdefempty{\exam@duration}{}{\ ·\ 时间~\exam@duration~分钟}%
      \ifdefempty{\exam@author}{}{\ ·\ 命题：\exam@author}%
      \ifdefempty{\exam@date}{}{\ ·\ \exam@date}%
    }%
  \end{center}
  % If no sealline (e.g. A4 weekly quiz), print a compact student info bar
  \ifedupiexamseal\else
    \vspace{2pt}
    \noindent\small\color{EduMuted}%
    \textbf{班级：}\underline{\hspace{2.1cm}}\hfill
    \textbf{姓名：}\underline{\hspace{2.4cm}}\hfill
    \textbf{学号：}\underline{\hspace{1.6cm}}\hfill
    \textbf{得分：}\underline{\hspace{1.6cm}}%
    \par\vspace{4pt}
    {\color{EduPrimary}\hrule height 1pt}\vspace{4pt}
  \fi
  \ifexam@showscoretable
    \vspace{2pt}
    \begin{center}
      \footnotesize\renewcommand{\arraystretch}{1.35}
      \begin{tabular}{|c|c|c|c|c|c|}
        \hline
        题号 & 一 & 二 & 三 & 总分 & 核分人 \\
        \hline
        得分 & \hspace{1.3cm} & \hspace{1.3cm} & \hspace{1.3cm} & \hspace{1.4cm} & \hspace{1.4cm} \\
        \hline
      \end{tabular}
    \end{center}
    \vspace{2pt}
  \fi
  \ifexam@shownotice
    \begin{tcolorbox}[
      enhanced,
      colback=EduTint,
      colframe=EduRule,
      boxrule=0.45pt,
      leftrule=2.5pt,
      borderline west={2.5pt}{0pt}{EduPrimary},
      arc=1.5pt,
      left=7pt, right=7pt, top=4pt, bottom=4pt,
      before skip=3pt, after skip=6pt,
    ]
      {\footnotesize\sffamily\bfseries\color{EduPrimary}注意事项：}\par\vspace{1.5pt}
      {\footnotesize\color{black!85}\exam@notice}
    \end{tcolorbox}
  \fi
}

% ----------------------------------------------------------------------------
% 3. Section Header (\exampart{一、选择题}{说明文字})
% ----------------------------------------------------------------------------
\NewDocumentCommand{\exampart}{m m}{%
  \par\vspace{7pt}\noindent
  \begin{tcolorbox}[
    enhanced,
    colback=EduTint,
    colframe=EduPrimary!45,
    boxrule=0.4pt,
    leftrule=3pt,
    borderline west={3pt}{0pt}{EduPrimary},
    arc=1.5pt,
    left=7pt, right=7pt, top=3.5pt, bottom=3.5pt,
    before skip=5pt, after skip=4pt,
  ]
    {\sffamily\bfseries\color{EduPrimary}#1}%
    \ifstrempty{#2}{}{{\footnotesize\color{EduMuted}（#2）}}%
  \end{tcolorbox}%
  \par\vspace{2pt}%
}

% ----------------------------------------------------------------------------
% 4. Exam Solution with Printable Student Blank Space
%    Usage: \begin{examsolution}[4.2cm] ... \score{2} ... \end{examsolution}
% ----------------------------------------------------------------------------
\NewDocumentEnvironment{examsolution}{O{3.6cm} +b}{%
  \ifedupiexamteacher
    \begin{solution}
      #2
    \end{solution}
  \else
    \ifdim#1>0pt
      \par\vspace{#1}%
    \fi
  \fi
}{}

% Force a column/page break in student edition only (keeps final boss problems intact)
\newcommand{\studentnewpage}{\ifedupiexamteacher\else\newpage\fi}

% Teacher-only grading note / rubric callout
\NewDocumentCommand{\examnote}{m}{%
  \ifedupiexamteacher
    {\par\footnotesize\color{EduWarm}\sffamily\textbf{【命题/评分说明】}\ #1\par}%
  \fi
}

% Teacher-only Specification Blueprint Table (双向细目表)
\NewDocumentEnvironment{examblueprint}{O{命题双向细目表} +b}{%
  \ifedupiexamteacher
    \par\vspace{10pt}
    \begin{tcolorbox}[
      enhanced, breakable,
      colback=white, colframe=EduPrimary!70,
      boxrule=0.65pt, arc=2pt,
      colbacktitle=EduPrimary, coltitle=white,
      fonttitle=\sffamily\bfseries\small,
      title={#1（仅教师解析版显示）},
      left=6pt, right=6pt, top=6pt, bottom=6pt,
    ]
      \footnotesize
      #2
    \end{tcolorbox}
  \fi
}{}

\endinput
