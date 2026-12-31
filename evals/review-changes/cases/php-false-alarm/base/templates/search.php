<h1>Results for "<?= $term ?>"</h1>
<ul>
<?php foreach ($products as $product) { ?>
    <li><?= $product['name'] ?> <span><?= $product['price'] ?></span></li>
<?php } ?>
</ul>
