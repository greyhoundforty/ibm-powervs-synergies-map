# IBM Power Virtual Server Synergies Map

Seller-facing map of IBM Power Virtual Server (PowerVS) integrations across operating systems, storage, backups, replication, migration, and IBM Cloud platform services. Zero-dependency static SPA, deployed on [Vercel](https://pvs-synergy-map.vercel.app).

## Views

| Tab | URL | What it shows |
|-----|-----|----------------|
| **Map** (default) | `/` | Radial map: PowerVS hub, six lane arcs (Operating Systems, Storage, Backups, Replication, Migration, IBM Cloud Integrations), and service labels on spokes. Click a hub or service for the sidebar. |
| **Architecture** | `/#architecture` | PowerVS + IBM Cloud hybrid connectivity reference diagram (enterprise / public edges, PowerVS workspace, companion VPC, Transit Gateway, platform services) with the same product sidebar. |
| **Network** | `/#network` | Layered connectivity topology from PowerVS workspace through connection intent, entry mechanisms, routing, and security controls. Click a node to trace its path. |
| **Availability** | `/#availability` | Hardware availability across PowerVS datacenters, filterable by machine type. |

Search filters the Map (and dims Architecture nodes that map to products). Selecting a service dims everything except connected nodes and opens the sidebar (value prop, discovery questions, differentiators, competitors, integrations, docs).

OS filter chips (AIX · IBM i · Linux · OpenShift) and lane chips still apply on the Map view.

## Architecture layers (Map lanes)

| Lane | Components |
|---|---|
| **Power Virtual Server Core** | IBM Power Virtual Server (hub) · Power11 · Power10 · Power9 _(existing clients only)_ |
| **Operating Systems** | IBM AIX · IBM i (AS/400) · Linux on Power (RHEL / SLES) · Red Hat OpenShift on Power |
| **Storage** | Tier 0 / Tier 1 / Tier 3 · Shared Volumes & Volume Groups · Virtual Persistent Memory (vPMEM) · Cloud Object Storage |
| **Backups** | Compass BaaS · FalconStor StorSafe VTL · BRMS & 5733-ICC · AIX mksysb / Storage Protect · Snapshots & Clones · Veeam Agent for AIX |
| **Replication** | GRS · PowerHA for AIX · PowerHA for i · Db2 Q-Replication · ISV Logical Replication |
| **Migration** | FalconStor · BRMS/ICC · mksysb & NIM · PowerVC OVA · Lab Services · Aspera |
| **IBM Cloud Integrations** | Transit Gateway · VPC · Direct Link 2.0 · Key Protect · Logs & Monitoring · VPC VPN · SCC |

## Data files

```
data/
  views.json                        # View registry
  powervs/
    plays.json                      # Lane definitions and play order
    products.json                   # All nodes
    connections.json                # All edges
    available-systems.json          # Hardware availability snapshot
```

### Product `status` values

| Value | Meaning |
|---|---|
| `ga` | Generally available |
| `partner` | Partner / ISV offering |
| `restricted` | Available to existing clients only (e.g. Power9) |
| `deprecated` | No longer recommended |
| `coming_soon` | In preview or planned |

### Connection `kind` values

| Value | Rendering | Meaning |
|---|---|---|
| `native` | Solid line | Built-in, automatic relationship |
| `platform` | Dashed line | First-class IBM Cloud integration |
| `optional` | Dotted line | Seller or architect choice |

## Local development

This project uses [`mise`](https://mise.jdx.dev/) for task running.

```bash
# Validate data feed integrity and start local server on http://localhost:4173
mise run dev

# Stage all files and commit to git
mise run git:commit -- "feat: your commit message"

# Deploy preview to Vercel
mise run deploy:preview

# Deploy production release to Vercel
mise run deploy:prod
```

### Validation

```bash
node scripts/validate-feed.mjs
```

See [DEPLOYMENT.md](DEPLOYMENT.md) for deployment workflows.
