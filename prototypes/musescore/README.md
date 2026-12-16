# Hallelujah 六页合唱谱验证
在本目录使用 Windows PowerShell，Python 3.13、PyMuPDF、NumPy、FFmpeg 及上级 samples 目录。
    
    $env:PDF="C:/Users/daren_admin/Downloads/HallelujahChorus_Henning_Tr.pdf"
    py run.py

针对这份 MuseScore 文件按 Leland 字形、谱号坐标、谱线和小节框读取音符及休止，输出 raw.json。按谱人工核对系统起始小节、调号、声部顺序、连音类型及力度落点，按 16 分音符为一个时间单位输出 voices.json。速度见试听说明。时间统计从程序开始至校验 ZIP，包含库加载。输出目录仅用于本曲，重复执行覆盖本曲生成文件。
