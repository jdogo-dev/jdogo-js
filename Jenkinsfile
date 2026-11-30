// jdogo-js: test, build and (on a release tag, when asked) publish to npm.
//
// Jenkins runs in Docker with the host's Docker socket, like the other kernel-gate pipelines: each tool
// runs in its own pinned container against the job's workspace on the host.
//
// Credentials (Jenkins > Credentials):
//   npm-publish-token   Secret text: an npm granular access token with publish rights on "jdogo"
pipeline {
  agent any

  options {
    disableConcurrentBuilds()
    buildDiscarder(logRotator(numToKeepStr: '20'))
    timeout(time: 30, unit: 'MINUTES')
    timestamps()
  }

  parameters {
    booleanParam(name: 'PUBLISH', defaultValue: false, description: 'On a release tag (vX.Y.Z): publish the package to npm')
  }

  environment {
    NODE_IMAGE     = 'node:20-slim@sha256:2cf067cfed83d5ea958367df9f966191a942351a2df77d6f0193e162b5febfc0'
    GITLEAKS_IMAGE = 'ghcr.io/gitleaks/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f'
    NPM_CACHE_VOLUME = 'jenkins-shared-npm'
  }

  stages {
    stage('Resolve Workspace Mount') {
      steps {
        script {
          env.JENKINS_HOME_SOURCE = sh(
            script: '''docker inspect "$HOSTNAME" --format '{{range .Mounts}}{{if eq .Destination "/var/jenkins_home"}}{{.Source}}{{end}}{{end}}' ''',
            returnStdout: true
          ).trim()
          if (!env.JENKINS_HOME_SOURCE) {
            error 'Could not resolve the host mount backing /var/jenkins_home in the Jenkins container.'
          }
          env.HOST_WORKSPACE = "${env.JENKINS_HOME_SOURCE}/workspace/${env.JOB_NAME}"
        }
      }
    }

    stage('Fetch Spec Fixtures') {
      steps {
        // The jdogo-dev repositories are private. git gets the token from a one-off credential helper,
        // so it is never part of a URL, the git config or the build log.
        withCredentials([usernamePassword(credentialsId: 'github-jdogo-dev', usernameVariable: 'GH_USER', passwordVariable: 'GH_TOKEN')]) {
          sh '''
            git submodule sync --recursive
            git -c credential.helper= -c 'credential.helper=!f() { echo "username=$GH_USER"; echo "password=$GH_TOKEN"; }; f' submodule update --init --recursive
          '''
        }
      }
    }

    stage('Scan Repository for Secrets') {
      steps {
        sh '''
          docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp \
            -v "$HOST_WORKSPACE":/repo:ro "$GITLEAKS_IMAGE" \
            dir /repo --config=/repo/.gitleaks.toml --no-banner --no-color --redact
        '''
      }
    }

    stage('Build and Test') {
      steps {
        sh '''
          docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_cache=/tmp/.npm \
            -v "$HOST_WORKSPACE":/workspace -v "$NPM_CACHE_VOLUME":/tmp/.npm -w /workspace \
            "$NODE_IMAGE" sh -ec '
              npm ci --no-audit --no-fund
              npm run build
              npm test
              node bin/jdogo.js --version
              for e in examples/*.js; do node "$e" > /dev/null; done
              rm -f jdogo-*.tgz
              npm pack'
          sha256sum jdogo-*.tgz | tee SHA256SUMS
        '''
        archiveArtifacts artifacts: 'jdogo-*.tgz,SHA256SUMS', fingerprint: true
      }
    }

    stage('Publish to npm') {
      when {
        allOf {
          buildingTag()
          expression { params.PUBLISH }
        }
      }
      steps {
        sh '''
          VERSION="${TAG_NAME#v}"
          test "$(node -p "require('./package.json').version" 2>/dev/null || grep -m1 '"version"' package.json | cut -d'"' -f4)" = "$VERSION" \
            || { echo "Tag $TAG_NAME does not match the version in package.json"; exit 1; }
        '''
        withCredentials([string(credentialsId: 'npm-publish-token', variable: 'NPM_TOKEN')]) {
          sh '''
            set +x
            docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e NPM_TOKEN \
              -v "$HOST_WORKSPACE":/workspace -w /workspace \
              "$NODE_IMAGE" sh -ec '
                printf "//registry.npmjs.org/:_authToken=%s\\n" "$NPM_TOKEN" > /tmp/.npmrc
                npm publish jdogo-*.tgz --access public --userconfig /tmp/.npmrc'
          '''
        }
      }
    }
  }

  post {
    success { echo "jdogo-js: ${env.TAG_NAME ?: env.BRANCH_NAME ?: 'build'} passed" }
    failure { echo 'jdogo-js: build failed' }
  }
}
