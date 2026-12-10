# Development loop: `tilt up` from the repository root (cluster: service/deploy/kind/cluster.yaml).
# Tilt rebuilds a service's image when its folder changes and redeploys it.
load('ext://helm_resource', 'helm_resource')

allow_k8s_contexts('kind-sensepath')

SERVICES = ['identity', 'catalog', 'training', 'devices', 'billing', 'support', 'media', 'ml-worker', 'packager', 'gateway', 'web']

IGNORE = ['**/.venv', '**/bin', '**/obj', '**/target', '**/node_modules', '**/dist', '**/.angular', '**/chart']

# identity, catalog, training, devices, billing, support, media, ml-worker and packager also need the shared building blocks and the Protobuf contracts.
for svc in ['identity', 'catalog', 'training', 'devices', 'billing', 'support', 'media', 'ml-worker', 'packager']:
    docker_build('sensepath-' + svc, 'service', dockerfile='service/%s/Dockerfile' % svc,
                 only=[svc, 'building-blocks', 'contracts'], ignore=IGNORE)
docker_build('sensepath-gateway', 'service/gateway', ignore=IGNORE)
docker_build('sensepath-web', 'service/web', ignore=IGNORE)

charts = ['service/%s/chart' % s for s in SERVICES] + ['service/deploy/helm/sensepath']
local_resource(
    'chart-deps',
    cmd=' && '.join(['helm dependency update ' + c for c in charts]),
    deps=[c + '/Chart.yaml' for c in charts] + ['service/deploy/helm/sensepath-lib'],
    labels=['infra'],
)

# `helm upgrade --install` (not `helm template`), so generated passwords and keys survive redeploys.
helm_resource(
    'sensepath',
    'service/deploy/helm/sensepath',
    namespace='sensepath',
    flags=['--create-namespace'],
    image_deps=['sensepath-' + s for s in SERVICES],
    image_keys=[('%s.image.repository' % s, '%s.image.tag' % s) for s in SERVICES],
    deps=['service/deploy/helm'] + ['service/%s/chart' % s for s in SERVICES],
    resource_deps=['chart-deps'],
    labels=['sensepath'],
)

local_resource('links', cmd='echo', labels=['sensepath'], resource_deps=['sensepath'], links=[
    link('http://localhost:8080', 'SensePath'),
    link('http://localhost:8025', 'Mailpit'),
    link('http://localhost:3000', 'Grafana'),
])
