"""兼容旧入口；完整构建、自动升版和发布由 release.py 统一处理。"""
from release import main

if __name__ == "__main__":
    main()
