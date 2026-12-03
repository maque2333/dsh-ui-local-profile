# dsh-ui-local-profile

在 DSH 左侧栏底部的账号入口显示本机自定义头像和名称；在「设置 → 个人资料」中编辑，只改本机显示，不改 DeepSeek 账号资料。不依赖 `dsh-superagent`。

## 在 DSH 中安装

1. 打开 **插件 → 添加插件**。
2. 粘贴本仓库地址：

   ```text
   https://github.com/maque2333/dsh-ui-local-profile
   ```

3. 安装后启用；如提示需要重启 DSH，重启即可。
4. 插件页应出现一个独立的「本机资料」bundle。

CLI：

```bash
dsh plugin --profile desktop add \
  https://github.com/maque2333/dsh-ui-local-profile
```

## 数据

资料保存在本机 `~/.dsh/state/local-profile/`（`DSH_HOME` 可覆盖根目录），不读取凭据、不访问外部网络。

## 兼容性

- DSH `>=0.2.1 <0.3.0`（在 DSH 0.2.2-rc.5、macOS 实测）。
- 无构建步骤，`lib/*.js` 直接加载。

## 许可

MIT。详见 [LICENSE](LICENSE)。
