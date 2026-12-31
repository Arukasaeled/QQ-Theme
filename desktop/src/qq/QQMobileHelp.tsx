import { useOrcaTeamFeatureBlocked } from '@/lib/orca-team-policy'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { ORCA_CLOUD_TEAM_POLICY_FLAGS } from '../../../shared/orca-profiles/orca-cloud-team-policy'

export function QQMobileHelp({ lan, addressMissing }: { lan: boolean; addressMissing: boolean }) {
  const build = useAppStoreKey('updateStatus', (status) =>
    status.state === 'idle' ? status.qq : undefined
  )
  const auth = useAppStoreKey('orcaProfileAuthStatus')
  const blocked = useOrcaTeamFeatureBlocked(ORCA_CLOUD_TEAM_POLICY_FLAGS.mobileRelay)
  if (!build) return null
  const cloud = blocked || auth?.managedGate?.blocked
    ? '组织策略限制了 Relay，请联系管理员。'
    : auth?.configured === false
      ? '此入口未配置 Orca Cloud。请使用匹配的 QQ 便携版或官方 Orca 登录。'
      : auth?.state === 'reconnect-required'
        ? '请在这台电脑上重新登录 Orca 账号。'
        : auth?.state === 'connected' && auth.capabilities?.flags['relay.use'] === false
          ? '当前账号没有 Relay 使用权限，请核对账号或联系管理员。'
          : null
  const address = lan && addressMissing
    ? '尚未选中直连地址。请刷新地址列表，选择手机可达的本机网卡。'
    : null
  return (
    <div className="space-y-2 text-xs leading-relaxed text-muted-foreground" data-qq-mobile-help="">
      {(cloud || address) && <p role="status" className="text-foreground">{cloud} {address}</p>}
      <details>
        <summary className="cursor-pointer font-medium text-foreground">手机连不上？检查连接和页面版本</summary>
        <div className="mt-2 grid gap-2">
          <p><strong>直连超时</strong>　选择本机，检查手机与电脑是否同网或已接入同一 Tailscale 网络。重选可达地址，按当前端口重新配对。直连无需登录。</p>
          <p><strong>已配对但工作区打不开</strong>　本机手机页面 {build.mobilePageVersion}，协议 {build.mobileProtocolVersion}，最低兼容 {build.mobileMinProtocolVersion}。核对手机 App 版本。若提示缺少页面，请修复与 QQ 匹配的 Orca {build.version} 安装。</p>
          <p><strong>外网无法连接</strong>　主机需登录 Orca 账号、允许 Relay 并保持在线。请在手机切换网络后实际打开会话，单独收到推送无法确认远控可用。</p>
        </div>
      </details>
    </div>
  )
}
