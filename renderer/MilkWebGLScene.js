import * as THREE from './vendor/three/three.module.js';
import {OBJLoader} from './vendor/three/OBJLoader.js';

export function createMilkScene(host,nodes) {
  const renderer = new THREE.WebGLRenderer({antialias:true,alpha:true});
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48,1,.01,100);
  const content = new THREE.Group();
  scene.add(content,new THREE.HemisphereLight(0xffffff,0x53608b,2));
  const light = new THREE.DirectionalLight(0xffffff,2);
  light.position.set(3,4,5);
  scene.add(light);
  const loader = new OBJLoader();
  let observer;
  function dispose() {
    observer?.disconnect();
    content.traverse(item => {
      item.geometry?.dispose();
      for (const material of [item.material].flat()) material?.dispose();
    });
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
  }
  try {
    for (const node of nodes) {
      const {attrs}=node;
      if (node.tag === 'Mesh') {
        if (!node.meshSource) continue;
        const mesh = loader.parse(node.meshSource);
        if (!mesh.children.length) throw Error('OBJ に描画可能なメッシュがありません。');
        content.add(mesh);
      } else {
        const size = Math.max(.08,Math.min(2,Number(attrs.width || 48)/48));
        const box = new THREE.Mesh(new THREE.BoxGeometry(size,size,size),
          new THREE.MeshStandardMaterial({color:attrs.fill || '#6366f1'}));
        box.position.set(Number(attrs.x || 0)/48,-Number(attrs.y || 0)/48,Number(attrs.z || 0)/48);
        content.add(box);
      }
    }
    const bounds = new THREE.Box3().setFromObject(content);
    if (!bounds.isEmpty()) {
      const center = bounds.getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3()).length();
      if (!Number.isFinite(size) || size <= 0) throw Error('メッシュの寸法が不正です。');
      content.position.copy(center).multiplyScalar(-1);
      camera.position.set(size*.75,size*.50,size*1.4);
      camera.lookAt(0,0,0);
      camera.far = Math.max(100,size*5);
      camera.near = Math.max(.0001,size/1000);
    } else camera.position.z=4;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1,2));
    host.appendChild(renderer.domElement);
    function draw() { renderer.render(scene,camera); }
    function resize() {
      const width = Math.max(1,host.clientWidth), height = Math.max(1,host.clientHeight);
      camera.aspect = width/height;
      camera.updateProjectionMatrix();
      renderer.setSize(width,height);
      draw();
    }
    observer=new ResizeObserver(resize);
    observer.observe(host);
    resize();
    return {rotate(angle) { scene.rotation.y=angle*Math.PI/180; draw(); },dispose};
  } catch(error) { dispose(); throw error; }
}
