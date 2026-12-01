import * as THREE from 'three';

// init
const camera = new THREE.PerspectiveCamera(
  15,
  window.innerWidth / window.innerHeight,
  0.01,
  10
);
camera.position.z = 1;

const scene = new THREE.Scene();
scene.background = new THREE.Color();

const geometry = new THREE.CylinderGeometry(0, 0.1, 0.16, 3) ;
const material = new THREE.MeshBasicMaterial();
material.color = new THREE.Color('#ff4040');

const rotateX = 0.5;
const rotatey = 0.3;
const edgesGeometry = new THREE.EdgesGeometry( geometry, 10.06 );
const material2 = new THREE.LineBasicMaterial();
material2.color = new THREE.Color('#ffffff');
const edges = new THREE.LineSegments( edgesGeometry, material2 );
edges.rotateX(rotateX);
edges.rotateY(rotatey);
scene.add( edges );

const mesh = new THREE.Mesh(geometry, material);
mesh.rotateX(rotateX);
mesh.rotateY(rotatey);

scene.add(mesh);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setAnimationLoop(animation);
document.getElementById('webgl-3d').appendChild(renderer.domElement);

// animation
function animation(time) {
  renderer.render(scene, camera);
}
