# 从 macOS 终端打开 DeltaPane

仓库的 `scripts/deltapane` 使用 macOS 自带的 Bash 和 `open`。在项目目录下直接调用，无需安装命令或更改全局 PATH。每次请求通过 `open -n` 启动独立应用实例。终端命令成功代表系统接受了启动请求，比较、预览与保存仍在应用内完成。

```sh
scripts/deltapane --help
scripts/deltapane "examples/table/基线参数.csv" "examples/table/发布参数.csv"
scripts/deltapane "$HOME/工程 基线" "$HOME/工程 当前"
scripts/deltapane base.txt left.txt right.txt
```

传入一份文件或一个目录会载入左侧，右侧在应用中选取。两个参数必须同为文件或同为目录。三个参数只接受文件，依次作为共同基准、左侧和右侧进入三方合并。文件类型由应用识别。输入必须存在且可读，请为包含空格的路径加引号。若文件名为 `--help`、`-h` 或 `--`，可在文件名前增加 `--`。

若已设置非空的 `DELTAPANE_APP`，只尝试指定的本机应用包。未设置时按以下顺序查找可执行的 DeltaPane 包。

1. 启动脚本旁的 `DeltaPane.app`。
2. `/Applications/DeltaPane.app`。
3. 源码工程的 `target/release/bundle/macos/DeltaPane.app`，从脚本目录定位。

从源码构建后如需明确选用该版本，可在项目根目录执行以下命令。

```sh
DELTAPANE_APP="$PWD/target/release/bundle/macos/DeltaPane.app" \
  scripts/deltapane "examples/table/基线参数.csv" "examples/table/发布参数.csv"
```

只使用可信的应用包。脚本根据调用时的工作目录将输入转为绝对路径，逐个参数转交，不拼接执行命令。输入末级符号链接会被拒绝。退出码 64 表示参数数量或类型有误，66 表示输入不可用，69 表示找不到应用包或平台不适用。进入系统启动步骤后返回 `open` 的状态。

## 验证参数

```sh
node --experimental-strip-types --test tests/cli.test.ts
```

这项 macOS 测试使用临时目录和记录参数的 `open` 替身，覆盖中文、空格、通配符字面值、目录、相对路径、三方顺序、应用包选择与错误分支。不会拉起真实应用，也不会更改用户的 PATH。
