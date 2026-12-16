# 第 186 首 · 四声部离线验证
使用 Windows 上的 Python 3.13、PyMuPDF、NumPy 和 FFmpeg。在本目录执行以下命令。已有 samples 采样，无需联网。缺失时可先运行 py samples.py。
 
    py extract.py "C:/Users/daren_admin/Downloads/186 - 我家乃在天.pdf"
    py render.py
    py verify.py

extract.py 按本页字体、四降调号、速度及 SATB 上下排列假设解析符头，输入有哈希保护。score.json 保留音符位置与拍数。verify.py 对照人工读谱的音级和节奏，解码各 MP3 检查时长、起音能量及基频。基频偏差是短窗估计值。该谱没有明确的力度标记，采用均衡练习力度。其他谱式、休止、声部合并和变速需另行验证。音源署名见试听目录。

